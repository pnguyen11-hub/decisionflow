// Shared, synchronous ledger. Call only inside the usage SQLite transaction.
// Individual slots make release idempotent and distinguish unused capacity
// from requests that may already have reached the provider.
import {aiBudgetSlots,dailyNeuronCap,freeNeuronLimit,publicEstimateCap} from '../public/lib/ai-budget.js';

export const reservationTTL=10*60_000;
export const accountSnapshotTTL=15*60_000;
const dayMs=86_400_000;
const dayOf=ms=>new Date(ms).toISOString().slice(0,10);
const dayEnd=ms=>Date.parse(dayOf(ms)+'T00:00:00Z')+dayMs;
const nonnegative=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const validId=id=>typeof id==='string'&&/^[0-9a-f-]{36}$/i.test(id);

function schema(sql){
  sql('CREATE TABLE IF NOT EXISTS df_ai_slots (session_id TEXT NOT NULL, slot_key TEXT NOT NULL, day TEXT NOT NULL, estimate INTEGER NOT NULL, charge REAL NOT NULL, state TEXT NOT NULL, expires_ms INTEGER NOT NULL, updated_ms INTEGER NOT NULL, max_tokens INTEGER NOT NULL, PRIMARY KEY(session_id,slot_key))');
  sql('CREATE INDEX IF NOT EXISTS df_ai_slots_day ON df_ai_slots(day,state)');
  sql('CREATE INDEX IF NOT EXISTS df_ai_slots_expiry ON df_ai_slots(state,expires_ms)');
  sql('CREATE TABLE IF NOT EXISTS df_ai_days (day TEXT PRIMARY KEY, legacy_calls INTEGER, legacy_neurons REAL, account_used REAL, checked_ms INTEGER)');
}
function recover(sql,now){
  // No dispatch can be made from a released slot, even if an old process wakes up.
  sql("UPDATE df_ai_slots SET state='released', charge=0, updated_ms=? WHERE state='held' AND expires_ms<=?",now,now);
  sql("UPDATE df_ai_slots SET state='uncertain', updated_ms=? WHERE state='dispatched' AND expires_ms<=?",now,now);
}
function validSnapshot(snapshot,now){
  const at=Date.parse(snapshot?.checkedAt);
  return snapshot?.freePlan===true&&snapshot.exclusive===true&&nonnegative(snapshot.used)&&snapshot.used<=freeNeuronLimit&&
    Number.isFinite(at)&&at<=now&&dayOf(at)===dayOf(now)&&now-at<accountSnapshotTTL;
}
function validAudit(audit,day,count){
  if(audit?.version!==1||audit.day!==day||!Array.isArray(audit.calls)||audit.calls.length!==count||
     new Set(audit.calls.map(c=>c.id)).size!==count)return null;
  if(!audit.calls.every(c=>typeof c.id==='string'&&c.id&&c.httpStatus===200&&nonnegative(c.neurons)&&
    Number.isFinite(Date.parse(c.finished))&&dayOf(Date.parse(c.finished))===day))return null;
  return audit.calls.reduce((n,c)=>n+c.neurons,0);
}
function state(sql,now,{callCap,neuronCap=dailyNeuronCap,snapshot,legacyAudit,publicFree=false}){
  schema(sql);recover(sql,now);
  const day=dayOf(now),resetAt=new Date(dayEnd(now)).toISOString();
  sql('INSERT OR IGNORE INTO df_ai_days(day) VALUES(?)',day);
  // Legacy counters remain intact. Unknown legacy calls may not be assumed free.
  const legacy=sql('SELECT n FROM usage WHERE bucket=?','ai'+day)[0]?.n||0;
  let d=sql('SELECT * FROM df_ai_days WHERE day=?',day)[0];
  if(legacy===0){
    if(d.legacy_calls!==0)sql('UPDATE df_ai_days SET legacy_calls=0, legacy_neurons=0 WHERE day=?',day);
  }else if(d.legacy_calls!==legacy||d.legacy_neurons==null){
    const audited=validAudit(legacyAudit,day,legacy);
    if(audited!==null)sql('UPDATE df_ai_days SET legacy_calls=?,legacy_neurons=? WHERE day=?',legacy,audited,day);
  }
  // A lower/stale reading cannot erase already observed account usage. The
  // entire confirmed account total is added as a conservative upper bound on
  // outside usage (may double-count local charges if the dashboard includes them).
  if(validSnapshot(snapshot,now)){
    const at=Date.parse(snapshot.checkedAt);
    if(d.checked_ms==null||at>=d.checked_ms){
      sql('UPDATE df_ai_days SET account_used=?,checked_ms=? WHERE day=?',
        Math.max(d.account_used??0,snapshot.used),at,day);
    }
  }
  d=sql('SELECT * FROM df_ai_days WHERE day=?',day)[0];
  const start=dayEnd(now)-dayMs, previous=dayOf(start-1);
  // Be conservative about calls that may complete across the UTC reset.
  // They remain in the old day's history and temporarily count in the new day.
  const slots=sql("SELECT day,state,estimate,charge FROM df_ai_slots WHERE day=? OR (day=? AND ((state IN ('dispatched','uncertain') AND updated_ms>=?) OR (state='settled' AND updated_ms>=?)))",
    day,previous,start-reservationTTL,start);
  const occupied=slots.filter(s=>!['released','rejected'].includes(s.state));
  const pending=occupied.filter(s=>s.state==='held');
  const uncertain=occupied.filter(s=>['uncertain','dispatched'].includes(s.state));
  const settled=occupied.filter(s=>s.state==='settled');
  const sum=xs=>xs.reduce((n,s)=>n+s.charge,0);
  const legacyKnown=d.legacy_calls===legacy&&nonnegative(d.legacy_neurons);
  const accountFresh=validSnapshot(snapshot,now)&&d.checked_ms!=null&&now-d.checked_ms<accountSnapshotTTL;
  const anomaly=settled.some(s=>s.charge>s.estimate);
  const local=legacyKnown?d.legacy_neurons+sum(occupied):null;
  let reason='';
  if(!legacyKnown)reason='Current-day legacy AI usage has not been reconciled. Verify the saved receipts or wait for the daily reset.';
  else if(!accountFresh&&!publicFree)reason='Confirm today’s account-wide Workers AI usage in the private launcher (valid for 15 minutes).';
  else if(anomaly)reason='Provider usage exceeded its reserved estimate. Live AI is paused for this UTC day.';
  // Ceil whole totals rather than undercount fractional usage. Keep the exact
  // fractional charge in the ledger for diagnostics.
  // Independently enforce the public estimate, even when the provider
  // settles for less or yesterday's uncertain dispatch carries forward.
  const billable=publicFree?slots.filter(s=>s.state!=='released'):occupied;
  const publicEstimate=publicFree?billable.reduce((n,x)=>n+x.estimate,0)+
    legacy*Math.max(...aiBudgetSlots(['o1','o2']).map(x=>x.estimate)):0;
  const remaining=reason?0:Math.max(0,Math.min(neuronCap-Math.ceil(local+(d.account_used??0)),
    publicFree?publicEstimateCap-publicEstimate:Infinity));
  const calls=legacy+billable.length;
  const allowance={
    ai:{label:'Daily AI calls (used and reserved)',limit:publicFree?null:callCap,remaining:publicFree?null:Math.max(0,callCap-calls),resetAt,
      used:calls-pending.length,reserved:pending.length,note:pending.length+' unused stage slots held; '+uncertain.length+' dispatched or uncertain.'+(slots.some(x=>x.day!==day)?' Includes recent cross-midnight calls.':'')},
    aiNeurons:{label:'Conservative daily Neuron headroom',limit:neuronCap,remaining,resetAt,
      ...(d.checked_ms!=null?{checkedAt:new Date(d.checked_ms).toISOString()}:{}),
      ...(publicFree?{publicEstimate,publicEstimateCap}:{}),
      confirmedNeurons:legacyKnown?d.legacy_neurons+sum(settled):null,
      localCharged:legacyKnown?d.legacy_neurons+sum(settled)+sum(uncertain):null,
      reservedNeurons:sum(pending),uncertainNeurons:sum(uncertain),accountUsed:d.account_used,
      note:reason||(publicFree?'Local reservations only. Workers Free enforces the account limit.':'Account-wide reading '+d.account_used+'; local confirmed '+(d.legacy_neurons+sum(settled)).toFixed(2)+
        '; held '+sum(pending)+'; dispatched/uncertain '+sum(uncertain)+'. Local and account figures may overlap.')}
  };
  return {day,resetAt,reason,allowance};
}
function denied(s,required){
  const blocked=[];
  if(s.allowance.ai.remaining!==null&&required.calls>s.allowance.ai.remaining)blocked.push('ai');
  if(required.neurons>s.allowance.aiNeurons.remaining||s.reason)blocked.push('aiNeurons');
  return blocked.length?{ok:false,status:s.reason?503:429,blockedBy:blocked,allowance:s.allowance,
    error:blocked.map(k=>k==='aiNeurons'&&s.reason?s.reason:
      s.allowance[k].label+': '+s.allowance[k].remaining+' of '+s.allowance[k].limit+' left. This request needs '+(k==='ai'?required.calls:required.neurons)+'. Resets at '+s.resetAt+'.').join(' ')}:null;
}
const invalid=(message,status=400)=>({ok:false,status,error:message});
export function aiOperation(sql,now,settings,op,msg={}){
  let s=state(sql,now,settings);
  if(op==='status')return {ok:true,allowance:s.allowance};
  if(!validId(msg.sessionId))return invalid('Invalid AI reservation identity.');
  if(op==='reserve'){
    const ids=msg.optionIds;
    if(!Array.isArray(ids)||ids.length<2||ids.length>4||ids.some((id,i)=>id!=='o'+(i+1))||typeof msg.readiness!=='boolean')
      return invalid('Invalid AI reservation plan.');
    if(sql('SELECT slot_key FROM df_ai_slots WHERE session_id=? LIMIT 1',msg.sessionId).length)return invalid('This AI reservation already exists.',409);
    const slots=aiBudgetSlots(ids,msg.readiness),required={calls:slots.length,neurons:slots.reduce((n,x)=>n+x.estimate,0)};
    const failure=denied(s,required);if(failure)return failure;
    // No new AI dispatch close to midnight: avoid accounting a request against
    // the wrong free-tier day. Earlier completed slots are never erased.
    if(dayEnd(now)-now<=60_000)return invalid('AI allowance resets in less than a minute. Reconfirm the new day before research.',429);
    const expiry=Math.min(dayEnd(now),now+reservationTTL);
    for(const slot of slots)sql('INSERT INTO df_ai_slots VALUES(?,?,?,?,?,?,?,?,?)',msg.sessionId,slot.key,s.day,slot.estimate,slot.estimate,'held',expiry,now,slot.maxTokens);
    return {ok:true,slots,allowance:state(sql,now,settings).allowance};
  }
  if(op==='release'){
    // A failed or interrupted run may release only slots never dispatched.
    sql("UPDATE df_ai_slots SET state='released',charge=0,updated_ms=? WHERE session_id=? AND state='held'",now,msg.sessionId);
    sql("UPDATE df_ai_slots SET state='uncertain',updated_ms=? WHERE session_id=? AND state='dispatched'",now,msg.sessionId);
    return {ok:true,allowance:state(sql,now,settings).allowance};
  }
  const slot=sql('SELECT * FROM df_ai_slots WHERE session_id=? AND slot_key=?',msg.sessionId,msg.key)[0];
  if(!slot)return invalid('Unknown AI reservation slot.',409);
  if(op==='dispatch'){
    if(slot.state!=='held'||slot.day!==s.day)return invalid('AI reservation expired or has already been used.',409);
    if(dayEnd(now)-now<=60_000)return invalid('AI allowance resets in less than a minute. Reconfirm the new day before research.',429);
    // Include every other session's slots and any new account-wide observation.
    if(s.reason)return denied(s,{calls:0,neurons:1});
    const a=s.allowance.aiNeurons;
    // Check actual occupancy rather than merely remaining=0, which may mean
    // the current slot exactly fills the budget.
    if(Math.ceil(a.localCharged+a.reservedNeurons+a.accountUsed)>(settings.neuronCap??dailyNeuronCap)||
       settings.publicFree&&a.publicEstimate>publicEstimateCap||
       (!settings.publicFree&&s.allowance.ai.used+s.allowance.ai.reserved>settings.callCap))
      return invalid('The combined AI allowance no longer covers this reservation.',429);
    sql("UPDATE df_ai_slots SET state='dispatched',updated_ms=? WHERE session_id=? AND slot_key=?",now,msg.sessionId,msg.key);
    return {ok:true};
  }
  if(op==='settle'){
    if(['settled','rejected'].includes(slot.state))return {ok:true,overrun:slot.state==='settled'&&slot.charge>slot.estimate};
    if(!['dispatched','uncertain'].includes(slot.state))return invalid('AI slot was not dispatched.',409);
    let next='uncertain',charge=slot.estimate;
    if(msg.outcome==='actual'&&nonnegative(msg.neurons)){next='settled';charge=msg.neurons;}
    else if(msg.outcome==='rejected'&&slot.state==='dispatched'){next='rejected';charge=0;}
    // Unknown usage keeps the full reservation, including timeouts.
    sql('UPDATE df_ai_slots SET state=?,charge=?,updated_ms=? WHERE session_id=? AND slot_key=?',next,charge,now,msg.sessionId,msg.key);
    return {ok:true,overrun:next==='settled'&&charge>slot.estimate,allowance:state(sql,now,settings).allowance};
  }
  return invalid('Unknown AI allowance operation.');
}
