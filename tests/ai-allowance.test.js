import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {PrivateUsage,privateCaps} from '../scripts/private-usage.js';
import {aiBudget,aiBudgetSlots,dailyNeuronCap} from '../public/lib/ai-budget.js';
import {accountSnapshotTTL,reservationTTL} from '../src/ai-allowance.js';
import {privateResearch} from '../scripts/private-research.js';

const start=Date.parse('2026-12-10T08:30:00Z');
const confirmation=(now,used=0)=>({freePlan:true,exclusive:true,used,checkedAt:new Date(now).toISOString()});
const plan=()=>({sessionId:crypto.randomUUID(),optionIds:['o1','o2'],readiness:true});
const seedLegacy=(file,count,now=start)=>{
  const db=new DatabaseSync(file);
  db.exec('CREATE TABLE IF NOT EXISTS usage (bucket TEXT PRIMARY KEY, n INTEGER NOT NULL, until_ms INTEGER NOT NULL)');
  db.prepare('INSERT INTO usage VALUES(?,?,?)').run('ai'+new Date(now).toISOString().slice(0,10),count,Date.parse('2026-12-11T00:00:00Z'));
  db.close();
};
function fixture(t,used=0){
  const dir=mkdtempSync(path.join(os.tmpdir(),'df-neurons-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'usage.sqlite'), snapshot=confirmation(start,used);
  let now=start;
  const ledger=new PrivateUsage(file,()=>now,{snapshot});
  return {file,ledger,snapshot,get now(){return now},advance:n=>{now+=n}};
}
const actual=(ledger,p,key,neurons)=>{
  assert.ok(ledger.ai('dispatch',{sessionId:p.sessionId,key}).ok);
  assert.ok(ledger.ai('settle',{sessionId:p.sessionId,key,outcome:'actual',neurons}).ok);
};
test('reservation carries bounded four-call/476-Neuron plan across processes, reconciles exact charges and releases unused slots',t=>{
  const {file,ledger,snapshot}=fixture(t,1000),p=plan(),budget=aiBudget(2);
  assert.deepEqual(budget,{calls:4,neurons:476});
  assert.equal(privateCaps.ai,64);assert.equal(dailyNeuronCap,8000);
  const r=ledger.ai('reserve',p);assert.ok(r.ok);
  assert.equal(r.allowance.ai.remaining,60);
  assert.equal(r.allowance.aiNeurons.remaining,8000-1000-476);
  assert.equal(r.allowance.aiNeurons.reservedNeurons,476);
  assert.equal(ledger.ai('reserve',p).status,409);
  const other=new PrivateUsage(file,()=>start,{snapshot});
  actual(other,p,'readiness',.5115);
  actual(ledger,p,'fact:o1',11.23);
  assert.equal(ledger.ai('dispatch',{sessionId:p.sessionId,key:'fact:o1'}).status,409);
  assert.ok(ledger.ai('settle',{sessionId:p.sessionId,key:'fact:o1',outcome:'actual',neurons:0}).ok);
  // Duplicate settlement cannot alter the first verified response.
  const closed=ledger.ai('release',{sessionId:p.sessionId});
  assert.equal(closed.allowance.ai.remaining,62);
  assert.equal(closed.allowance.aiNeurons.localCharged,11.7415);
  assert.equal(closed.allowance.aiNeurons.remaining,6988);
  assert.deepEqual(ledger.ai('release',{sessionId:p.sessionId}).allowance,closed.allowance);
});
test('expired held slots are recovered but dispatched/uncertain slots retain the full charge',t=>{
  const f=fixture(t),p=plan(),r=f.ledger.ai('reserve',p);
  assert.ok(r.ok);
  const estimate=r.slots.find(s=>s.key==='readiness').estimate;
  assert.ok(f.ledger.ai('dispatch',{sessionId:p.sessionId,key:'readiness'}).ok);
  f.advance(reservationTTL+1);
  const status=f.ledger.ai('status').allowance;
  assert.equal(status.ai.used,1);assert.equal(status.ai.reserved,0);
  assert.equal(status.aiNeurons.uncertainNeurons,estimate);
  assert.equal(status.aiNeurons.remaining,8000-estimate);
  assert.equal(f.ledger.ai('dispatch',{sessionId:p.sessionId,key:'fact:o1'}).status,409);
  f.ledger.ai('release',{sessionId:p.sessionId});
  f.ledger.ai('settle',{sessionId:p.sessionId,key:'readiness',outcome:'rejected'}); // cannot refund an uncertain charge
  assert.equal(f.ledger.ai('status').allowance.aiNeurons.uncertainNeurons,estimate);
  // A later actual response can settle, but never an inferred zero.
  assert.ok(f.ledger.ai('settle',{sessionId:p.sessionId,key:'readiness',outcome:'actual',neurons:7}).ok);
  assert.equal(f.ledger.ai('status').allowance.aiNeurons.localCharged,7);
});
test('confirmed rejection refunds only the dispatched slot; timeout and missing usage remain charged',t=>{
  const {ledger}=fixture(t),p=plan();
  ledger.ai('reserve',p);
  const settle=(key,outcome)=>{assert.ok(ledger.ai('dispatch',{sessionId:p.sessionId,key}).ok);assert.ok(ledger.ai('settle',{sessionId:p.sessionId,key,outcome}).ok);};
  settle('readiness','rejected');
  settle('fact:o1','uncertain');
  settle('fact:o2','actual'); // no provider measurement -> uncertain
  const result=ledger.ai('release',{sessionId:p.sessionId});
  const estimates=aiBudgetSlots(p.optionIds).filter(x=>x.key.startsWith('fact')).reduce((n,x)=>n+x.estimate,0);
  assert.equal(result.allowance.ai.remaining,62);
  assert.equal(result.allowance.aiNeurons.localCharged,estimates);
  assert.equal(result.allowance.aiNeurons.uncertainNeurons,estimates);
});
test('outside account activity, missing confirmations, lower readings and stale dates fail closed',t=>{
  const f=fixture(t,7100);
  const p=plan(),r=f.ledger.ai('reserve',p);assert.ok(r.ok);
  const blocked=f.ledger.ai('reserve',plan());assert.ok(!blocked.ok);assert.ok(blocked.blockedBy.includes('aiNeurons'));
  const changed=new PrivateUsage(f.file,()=>f.now,{snapshot:confirmation(f.now,7900)});
  assert.ok(!changed.ai('dispatch',{sessionId:p.sessionId,key:'readiness'}).ok);
  assert.ok(!changed.ai('reserve',plan()).ok);
  const lower=new PrivateUsage(f.file,()=>f.now,{snapshot:confirmation(f.now,0)});
  assert.equal(lower.ai('status').allowance.aiNeurons.accountUsed,7900);
  const missing=new PrivateUsage(f.file,()=>f.now);
  assert.equal(missing.ai('reserve',plan()).status,503);
  f.advance(accountSnapshotTTL+1);
  assert.equal(f.ledger.ai('reserve',plan()).status,503);
  const wrongDay=new PrivateUsage(f.file,()=>Date.parse('2026-12-11T00:05:00Z'),{snapshot:f.snapshot});
  assert.equal(wrongDay.ai('status').allowance.aiNeurons.remaining,0);
});
test('independent concurrent process reservations cannot exceed combined call/Neuron budget',async t=>{
  const f=fixture(t,7100);
  // Two independent SQLite connections contend for the same 900 Neurons:
  // each requests a full 476-Neuron reservation.
  const code=`
    import {PrivateUsage} from './scripts/private-usage.js';
    const p=JSON.parse(process.argv[1]);
    const ledger=new PrivateUsage(p.file,()=>p.now,{snapshot:p.snapshot});
    console.log(JSON.stringify(ledger.ai('reserve',p.plan)));
  `;
  const run=p=>new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,['--input-type=module','-e',code,JSON.stringify({file:f.file,now:f.now,snapshot:f.snapshot,plan:p})]);
    let out='',err='';child.stdout.on('data',x=>out+=x);child.stderr.on('data',x=>err+=x);
    child.on('error',reject);child.on('close',n=>{if(n)reject(Error(err));else resolve(JSON.parse(out));});
  });
  const plans=[plan(),plan()];
  const results=await Promise.all(plans.map(run));
  assert.equal(results.filter(r=>r.ok).length,1);
  assert.ok(results.find(r=>!r.ok).blockedBy.includes('aiNeurons'));
  assert.equal(f.ledger.ai('status').allowance.ai.reserved,4);
  assert.equal(f.ledger.ai('status').allowance.aiNeurons.remaining,424);
});
test('64-call cap still applies even when actual Neuron charges are low',t=>{
  const {ledger}=fixture(t);
  for(let i=0;i<16;i++){
    const p=plan(),r=ledger.ai('reserve',p);assert.ok(r.ok);
    for(const s of r.slots)actual(ledger,p,s.key,1);
    ledger.ai('release',{sessionId:p.sessionId});
  }
  const final=ledger.ai('status').allowance;
  assert.equal(final.ai.remaining,0);assert.equal(final.aiNeurons.remaining,7936);
  const denied=ledger.ai('reserve',plan());
  assert.deepEqual(denied.blockedBy,['ai']);
});
test('legacy counts are preserved; unknown legacy Neurons block until audited or daily reset',t=>{
  const f=fixture(t,400);
  seedLegacy(f.file,13);
  assert.equal(f.ledger.ai('reserve',plan()).status,503);
  const audit={version:1,day:'2026-12-10',calls:Array.from({length:13},(_,i)=>({id:'old-'+i,httpStatus:200,finished:new Date(start).toISOString(),neurons:i===12?39.04:30}))};
  const reconciled=new PrivateUsage(f.file,()=>start,{snapshot:f.snapshot,legacyAudit:audit});
  const status=reconciled.ai('status').allowance;
  assert.equal(status.ai.remaining,51);assert.equal(status.aiNeurons.localCharged,399.04);
  const p=plan();assert.ok(reconciled.ai('reserve',p).ok);reconciled.ai('release',{sessionId:p.sessionId});
  const db=new DatabaseSync(f.file,{readOnly:true});
  assert.equal(db.prepare('SELECT n FROM usage WHERE bucket=?').get('ai2026-12-10').n,13);
  db.close();
  // Existing aggregate refund route cannot refund a legacy AI count.
  reconciled.refund(['ai2026-12-10']);assert.equal(reconciled.ai('status').allowance.ai.remaining,51);
  const next=Date.parse('2026-12-11T00:10:00Z');
  const tomorrow=new PrivateUsage(f.file,()=>next,{snapshot:confirmation(next,0)});
  assert.equal(tomorrow.ai('status').allowance.ai.remaining,64);
  assert.equal(tomorrow.ai('status').allowance.aiNeurons.remaining,8000);
});
test('provider-reported overrun records the actual amount and blocks subsequent dispatch',t=>{
  const {ledger}=fixture(t),p=plan(),r=ledger.ai('reserve',p);
  const estimate=r.slots[0].estimate;
  assert.ok(ledger.ai('dispatch',{sessionId:p.sessionId,key:'readiness'}).ok);
  assert.ok(ledger.ai('settle',{sessionId:p.sessionId,key:'readiness',outcome:'actual',neurons:estimate+1}).overrun);
  assert.equal(ledger.ai('dispatch',{sessionId:p.sessionId,key:'fact:o1'}).status,503);
  ledger.ai('release',{sessionId:p.sessionId});
  assert.equal(ledger.ai('status').allowance.aiNeurons.localCharged,estimate+1);
  assert.equal(ledger.ai('reserve',plan()).status,503);
});
test('private Worker blocks paid Search and AI when confirmed outside usage leaves insufficient Neurons',async t=>{
  const f=fixture(t,7900);
  const config={DECISIONFLOW_FREE_ONLY:'1',TAVILY_API_KEY:'mock',CLOUDFLARE_ACCOUNT_ID:'1'.repeat(32),CLOUDFLARE_AI_TOKEN:'mock',
    DECISIONFLOW_USAGE_DB:f.file,DECISIONFLOW_AI_ACCOUNT_SNAPSHOT:JSON.stringify(confirmation(Date.now(),7900))};
  let statusChecks=0;
  const result=await privateResearch(JSON.stringify({action:'research',requestId:crypto.randomUUID(),options:[{name:'iPhone 15'},{name:'iPhone 16'}]}),config,{
    search:()=>assert.fail('No search before allowance'),extract:()=>assert.fail('No extraction before allowance'),
    call:async url=>{assert.equal(url,'https://api.tavily.com/usage');statusChecks++;
      return Response.json({account:{current_plan:'Researcher',plan_usage:0,plan_limit:1000,paygo_limit:null,paygo_usage:0}});}
  });
  const events=(await result.text()).trim().split('\n').map(JSON.parse);
  assert.equal(events.at(-1).kind,'error');
  assert.match(events.at(-1).message,/Neuron headroom/);
  assert.equal(statusChecks,1);
});

test('cross-midnight unresolved charges are preserved and conservatively carried into a fresh day',t=>{
  const f=fixture(t);
  const before=Date.parse('2026-12-10T23:57:00Z'),after=Date.parse('2026-12-11T00:02:00Z');
  const first=new PrivateUsage(f.file,()=>before,{snapshot:confirmation(before)});
  const p=plan(),r=first.ai('reserve',p);assert.ok(r.ok);
  assert.ok(first.ai('dispatch',{sessionId:p.sessionId,key:'readiness'}).ok);
  const tomorrow=new PrivateUsage(f.file,()=>after,{snapshot:confirmation(after)});
  const status=tomorrow.ai('status').allowance;
  assert.equal(status.ai.remaining,63);
  assert.equal(status.ai.reserved,0);
  assert.equal(status.aiNeurons.uncertainNeurons,r.slots[0].estimate);
  assert.match(status.ai.note,/cross-midnight/);
  assert.equal(tomorrow.ai('dispatch',{sessionId:p.sessionId,key:'fact:o1'}).status,409);
});
