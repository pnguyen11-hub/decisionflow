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
// Called only inside the shared Durable Object transaction. Serialize allowance
// checks through completion so two starts cannot reuse the same Tavily balance.
export function admit(sql,now,{visitor,id,finish},startCap=10){
  const day=Math.floor(now/86400000),end=(day+1)*86400000;
  sql('DELETE FROM usage WHERE until_ms<=? AND bucket LIKE ? ',now,'pub:%');
  if(finish){
    sql('DELETE FROM usage WHERE bucket=?','pub:active:'+id);
    return {ok:true};
  }
  const keys=['pub:all:'+day,'pub:user:'+day+':'+visitor,'pub:id:'+id];
  const used=k=>sql('SELECT n FROM usage WHERE bucket=?',k)[0]?.n||0;
  if(used(keys[0])>=Math.min(10,startCap)||used(keys[1])>=2||used(keys[2]))return {ok:false,status:429};
  if(sql("SELECT n FROM usage WHERE bucket LIKE 'pub:active:%'").length)return {ok:false,status:409};
  for(const k of keys)sql('INSERT INTO usage VALUES(?,?,?) ON CONFLICT(bucket) DO UPDATE SET n=n+1',k,1,end);
  sql('INSERT INTO usage VALUES(?,?,?)','pub:active:'+id,1,now+600000);
  return {ok:true};
}
