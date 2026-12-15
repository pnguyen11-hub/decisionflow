import {aiBudget} from '../public/lib/ai-budget.js';
import {aiOperation, reservationTTL} from './ai-allowance.js';

// Operator-only settings. Expire the billing confirmation after seven days.
export function enabled(env) {
  const age=Date.now()-Date.parse(env.FREE_PLANS_CHECKED_AT);
  return env.PUBLIC_RESEARCH==='on' && age>=0 && age<7*86400000 &&
    env.WORKERS_PLAN==='free' && env.TAVILY_PAYGO==='disabled' &&
    /^https:\/\/[a-z0-9.-]+$/.test(env.PUBLIC_ORIGIN) &&
    // Never publish malformed, concatenated or secret-length values.
    /^0x[\w-]{22}$/.test(env.TURNSTILE_SITE_KEY||'') &&
    env.TURNSTILE_SITE_KEY!==env.TURNSTILE_SECRET && env.TURNSTILE_SITE_KEY!==env.TAVILY_API_KEY &&
    !!env.TURNSTILE_SECRET && !!env.TAVILY_API_KEY && !!env.AI?.run && !!env.RESEARCH_USAGE;
}
export async function human(request,env) {
  const token=request.headers.get('X-Turnstile');
  if(!token||token.length>2048)return false;
  const res=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
    method:'POST',body:new URLSearchParams({secret:env.TURNSTILE_SECRET,response:token}),
    redirect:'error',signal:AbortSignal.timeout(8000)
  });
  if(!res.ok)return false;
  const data=await res.json();
  return data.success===true && data.action==='research' && data.hostname===new URL(env.PUBLIC_ORIGIN).hostname;
}
export async function visitor(request,env){
  // Cloudflare supplies the network address. Ignore browser IDs and forwarding headers.
  const ip=request.headers.get('CF-Connecting-IP');
  if(!ip||!request.cf||request.headers.has('CF-Worker'))return '';
  let network=ip;
  if(ip.includes(':')){
    const [left,right='']=new URL('https://['+ip+']/').hostname.slice(1,-1).split('::');
    const parts=s=>s?s.split(':'):[];
    const a=parts(left),b=parts(right);
    network=[...a,...Array(8-a.length-b.length).fill('0'),...b].slice(0,4).join(':');
  }
  const bytes=s=>new TextEncoder().encode(s);
  const key=await crypto.subtle.importKey('raw',bytes(env.TURNSTILE_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const hash=await crypto.subtle.sign('HMAC',key,bytes(new Date().toISOString().slice(0,10)+'/'+network));
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
}
// All operations below run in a synchronous shared-v1 SQLite transaction.
// A probe is local only. Only a verified start can contact the provider.
export const comparisonCredits=8;
const required=aiBudget(2,true);
const deny=(reason,status=429)=>({ok:false,status,reason});
const value=(sql,key,now)=>sql('SELECT n FROM usage WHERE bucket=? AND until_ms>?',key,now)[0]?.n;
const monthOf=now=>new Date(now).toISOString().slice(0,7);
const dayEnd=now=>(Math.floor(now/86400000)+1)*86400000;

function capacity(sql,now,cap,ai){
  const month=monthOf(now);
  const ceiling=Math.min(cap.month,value(sql,'pub:ceiling:'+month,now)??cap.month);
  if(ceiling-(value(sql,'m'+month,now)||0)<comparisonCredits)return deny('search');
  if(dayEnd(now)-now<=60000)return deny('reset');
  const {aiNeurons}=aiOperation(sql,now,ai,'status').allowance;
  if(aiNeurons.remaining<required.neurons)return deny('ai');
  return {ok:true};
}

export function admit(sql,now,{visitor,id,finish,probe},cap,ai){
  if(finish){
    sql('DELETE FROM usage WHERE bucket IN (?,?)','pub:active:'+id,'pub:hold:'+id);
    return {ok:true};
  }
  if(!probe&&value(sql,'pub:id:'+id,now))return deny('duplicate',409);
  if(sql("SELECT n FROM usage WHERE bucket LIKE 'pub:active:%' AND until_ms>? LIMIT 1",now).length)
    return deny('busy',409);
  if(value(sql,'pub:unverified',now))return deny('balance',503);
  // Retain short burst protection even for cached or unsuccessful attempts.
  const window=Math.floor(now/600000),burst='pub:burst:'+visitor+':';
  // Cloudflare caps LIKE patterns at 50 bytes. Keep the full network HMAC
  // and use the primary-key range for its ASCII UUID suffixes instead.
  if((value(sql,'w'+window,now)||0)>=cap.window ||
     (visitor&&sql('SELECT n FROM usage WHERE bucket>=? AND bucket<? AND until_ms>? LIMIT 2',burst,burst+'~',now).length>=2))
    return deny('cooldown');
  const check=capacity(sql,now,cap,ai);
  if(probe||!check.ok)return check;
  sql("DELETE FROM usage WHERE until_ms<=? AND bucket LIKE 'pub:%'",now);
  const record=(k,end)=>sql('INSERT INTO usage VALUES(?,?,?) ON CONFLICT(bucket) DO UPDATE SET n=n+1',k,1,end);
  // Keep the original daily counters as history for rollback. They never gate admission.
  const day=Math.floor(now/86400000);
  record('pub:all:'+day,dayEnd(now));
  record('pub:user:'+day+':'+visitor,dayEnd(now));
  record('pub:id:'+id,now+86400000);
  record('w'+window,(window+1)*600000);
  record(burst+id,now+600000);
  record('pub:active:'+id,Math.min(dayEnd(now),now+reservationTTL));
  return {ok:true};
}

// Preserve the most conservative observed ceiling. Provider reporting can
// lag. A flat or regressing reading cannot replenish a locally spent credit.
export function reservePublic(sql,now,{id,snapshot},cap,ai){
  const active=sql('SELECT until_ms FROM usage WHERE bucket=? AND until_ms>?','pub:active:'+id,now)[0];
  if(!active||value(sql,'pub:hold:'+id,now)!=null)return deny('duplicate',409);
  const account=snapshot?.tavily,key=snapshot?.tavilyKey;
  const valid=item=>Number.isSafeInteger(item?.limit)&&Number.isSafeInteger(item.remaining)&&
    item.remaining>=0&&item.remaining<=item.limit&&Date.parse(item.resetAt)>now;
  if(!valid(account)||(key&&!valid(key))){
    sql('INSERT OR REPLACE INTO usage VALUES(?,?,?)','pub:unverified',1,now+60000);
    return deny('balance',503);
  }
  const month=monthOf(now),spent=value(sql,'m'+month,now)||0;
  const available=Math.min(account.remaining,800-(account.limit-account.remaining),key?.remaining??Infinity);
  const ceiling=Math.min(cap.month,spent+available);
  sql('INSERT INTO usage VALUES(?,?,?) ON CONFLICT(bucket) DO UPDATE SET n=min(n,excluded.n)',
    'pub:ceiling:'+month,ceiling,Date.parse(account.resetAt));
  const check=capacity(sql,now,cap,ai);
  if(!check.ok)return check;
  const result=aiOperation(sql,now,ai,'reserve',{sessionId:id,optionIds:['o1','o2'],readiness:true});
  if(!result.ok)return deny(result.status===409?'duplicate':'ai',result.status);
  // Pair the full search hold with all four AI slots. Each dispatch moves
  // one held credit into the existing monthly counter before network I/O.
  sql('INSERT INTO usage VALUES(?,?,?)','pub:hold:'+id,comparisonCredits,active.until_ms);
  return {ok:true,slots:result.slots};
}
