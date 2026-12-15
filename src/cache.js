import {cacheCandidates,specAlternative} from '../public/lib/research-plan.js';
import { collectResults, alreadyCovered } from './sources.js';
import {researchChoices} from './allocation.js';
// The caller wraps each operation in a SQLite transaction (local or Durable Object).
const week = 7 * 86400000;
export async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, '0')).join('');
}
export function cacheOperation(sql, msg, now = Date.now()) {
  sql('CREATE TABLE IF NOT EXISTS research_cache (k TEXT PRIMARY KEY, v TEXT, expires INTEGER)');
  sql('DELETE FROM research_cache WHERE expires <= ?', now);
  const read = (key) => sql('SELECT v FROM research_cache WHERE k = ?', key)[0]?.v;
  const put = (key, value, ttl) =>
    sql('INSERT OR REPLACE INTO research_cache VALUES(?,?,?)', key, JSON.stringify(value), now + ttl);
  if (msg.op === 'claim') {
    if (read('id:' + msg.id) || read('lock:' + msg.key)) return { busy: true };
    put('id:' + msg.id, true, 86400000);
    put('lock:' + msg.key, msg.id, 600000);
    return { ok: true };
  }
  if (msg.op === 'release') {
    if (read('lock:' + msg.key) === JSON.stringify(msg.id))
      sql('DELETE FROM research_cache WHERE k=?', 'lock:' + msg.key);
    return { ok: true };
  }
  if (msg.op === 'put') {
    put('data:' + msg.key, msg.value, week);
    sql(
      "DELETE FROM research_cache WHERE k IN (SELECT k FROM research_cache WHERE k LIKE 'data:%' ORDER BY expires DESC LIMIT -1 OFFSET 256)"
    );
    return { ok: true };
  }
  return { value: JSON.parse(read('data:' + msg.key) ?? 'null') };
}

export function boundedResults(hits) {
  if (!Array.isArray(hits)) throw Error('Invalid search results');
  return hits
    .slice(0, 4)
    .filter((hit) => hit && typeof hit.url === 'string')
    .map((hit) =>
      Object.fromEntries(
        Object.entries({ url: 1800, title: 240, content: 3400, raw_content: 40000, published_date: 80 })
          .filter(([field]) => typeof hit[field] === 'string')
          .map(([field, limit]) => [field, hit[field].slice(0, limit)])
      )
    );
}
export async function prepareRun(stub, plan, options, profile, id, cacheOnly=false, allowExtract=false, reuseCachedExtracts, currentPlanOnly=false, interests={}) {
  const post = async (route, data) => {
    const res = await stub.fetch('https://usage/' + route, { method: 'POST', body: JSON.stringify(
      route==='reserve'?{...data,sessionId:id}:data
    ) });
    const result = await res.json();
    if (!res.ok)
      throw Object.assign(Error(result.error || 'Could not check the research allowance.'), {
        status: res.status,
        allowance: result.allowance,
        blockedBy: result.blockedBy
      });
    return result;
  };
  const cache = (data) => post('cache', data);
  const key = await digest([profile, options.map((o) => [o.name.toLowerCase(), o.url]).sort()]);
  if ((await cache({ op: 'claim', key, id })).busy)
    throw Object.assign(Error('This research request is already running or has already been submitted.'), {
      status: 409
    });
  const release = () => cache({ op: 'release', key, id });
  try {
    const checkpointKey=await digest(['evidence-checkpoint-v1',profile,options]);
    let checkpoint=cacheOnly?(await cache({op:'get',key:checkpointKey})).value:null;
    const legacyCheckpoint=checkpoint;
    // Older filtered checkpoints may have discarded useful exact-model sections.
    // Reprocess their retained raw search records when available, without a search.
    if(checkpoint?.sources?.some(s=>!Array.isArray(s.scopeSections)))checkpoint=null;
    const entries = new Map();
    const jobs=[],retainedHits=[];
    const choices=researchChoices(options,profile,interests,plan);
    const pool=choices||plan;
    const receiptKey=choices&&await digest(['allocation-v1',profile,options,interests,pool.map(j=>[j.query,j.domains])]);
    const receipt=receiptKey&&!cacheOnly&&(await cache({op:'get',key:receiptKey})).value;
    // Public requests use only the approved queries. Private replay still
    // supports legacy query formats from older evaluation checkpoints.
    for (const job of currentPlanOnly ? pool : cacheCandidates(options,profile,pool)) {
      if(entries.has(job.query))continue;
      const k=await digest(['basic-full-v2',job.query.toLowerCase(),job.domains]);
      let hit=(await cache({op:'get',key:k})).value;
      if(!currentPlanOnly && !hit && job.query!==job.query.toLowerCase())
        hit=(await cache({op:'get',key:await digest(['basic-full-v2',job.query,job.domains])})).value;
      if(!hit||entries.has(job.query)) continue;
      if(checkpoint){retainedHits.push({option:job.option,results:hit.results,retrieved:hit.retrieved});continue;}
      jobs.push({...job,originalStage:job.stage,stage:'cached evidence'});
      entries.set(job.query,{k,hit});
    }
    if(cacheOnly && !jobs.length && legacyCheckpoint)checkpoint=legacyCheckpoint;
    // An identical completed run must not spend eight more slots on its
    // unchosen alternatives. Verify the underlying raw cache still exists.
    const available=new Set([...entries.values()].map(e=>e.k));
    const complete=Array.isArray(receipt?.keys)&&receipt.keys.length>0&&receipt.keys.every(k=>available.has(k));
    if(complete){
      // Later searches for a different goal may have populated other
      // alternatives. Preserve the same input and stable citation order.
      const byKey=new Map(jobs.map(j=>[entries.get(j.query).k,j]));
      jobs.splice(0,jobs.length,...receipt.keys.map(k=>byKey.get(k)));
    }
    if (!cacheOnly&&!complete) for (const job of pool) {
      if (entries.has(job.query)) continue;
      const k = await digest(['basic-full-v2',job.query.toLowerCase(),job.domains]);
      jobs.push(job);
      entries.set(job.query,{k,hit:null});
    }
    // A fallback shares the owner's slot. Keep its cache separate and
    // reuse it even on offline replay. Never expand the approved plan.
    for(const job of checkpoint||choices?[]:plan){
      const alternative=specAlternative(job,profile);
      if(!alternative||entries.has(alternative.query))continue;
      const k=await digest(['basic-full-v2',alternative.query.toLowerCase(),alternative.domains]);
      const hit=(await cache({op:'get',key:k})).value;
      if(hit){
        entries.set(alternative.query,{k,hit});
        jobs.unshift({...alternative,stage:'cached evidence'});
      }else if(!cacheOnly){
        entries.set(alternative.query,{k,hit:null});
        const slot=jobs.find(j=>j.query===job.query);
        if(slot?.stage==='owner')jobs[jobs.indexOf(slot)]={...slot,alternative};
        else if(slot)jobs.push({...alternative,conditional:true});
      }
    }
    if(cacheOnly && !jobs.length && !checkpoint?.sources?.length) throw Object.assign(Error('No saved public evidence for these options.'),{status:404});
    const known=[],cachedHits=[];
    for(const job of jobs){
      const hit=entries.get(job.query).hit;
      if(hit){collectResults(hit.results,job.option,hit.retrieved,known,options,{profile});cachedHits.push({option:job.option,results:hit.results,retrieved:hit.retrieved});}
    }
    if(!cacheOnly&&cachedHits.length&&reuseCachedExtracts)
      await reuseCachedExtracts({hits:cachedHits,options,profile,interests,sources:known,cache});
    // The free-credit gate should not block a comparison already answered by
    // cached search AND extract content.
    const count=jobs.filter(job=>!entries.get(job.query).hit&&(choices||!alreadyCovered(job,known,profile,options,{purchaseCondition:job.purchaseCondition,purchaseTarget:job.purchaseTarget}))).length;
    const ceiling=cacheOnly||complete?0:Math.min(8,plan.length);
    let approved=count?Math.min(ceiling,count+(allowExtract?1:0)):0, attempts=0;
    let start=approved?await post('reserve',{phase:'start',count:approved}):null;
    // An extraction-only follow-up to cached searches must still pass the
    // same free allowance and comparison-start gate. Cached replay never does.
    async function takeTavilySlot() {
      if(cacheOnly||attempts>=ceiling)throw Object.assign(Error('The combined Tavily research limit was reached.'),{status:429,notDispatched:true});
      if(!start){
        approved=1;
        start=await post('reserve',{phase:'start',count:approved});
      }
      if(attempts>=approved)throw Object.assign(Error('The approved Tavily allowance for this run was reached.'),{status:429,notDispatched:true});
      attempts++;
    }
    const remainingTavily=()=>Math.max(0,Math.min(ceiling,approved||1)-attempts);
    async function finish(contacted) {
      try {
        if (!contacted && start?.charged?.length) await post('refund', { charged: start.charged });
      } finally {
        await release();
      }
    }
    const used=new Set();
    return {
      jobs, finish, retainedSources:checkpoint?.sources, retainedHits, takeTavilySlot, remainingTavily,
      allocation:choices?{ceiling,complete}:null,
      async rememberAllocation(){
        if(receiptKey&&!cacheOnly&&!complete&&used.size)await cache({op:'put',key:receiptKey,value:{keys:[...used]}});
      },
      saveEvidence:sources=>cache({op:"put",key:checkpointKey,value:{sources}}),
      cache,
      post,
      async retrieve(job, fetchResults) {
        const { k, hit } = entries.get(job.query);
        used.add(k);
        if (hit) return hit;
        const fresh = {
          results: boundedResults(await fetchResults(job)),
          retrieved: new Date().toISOString()
        };
        await cache({ op: 'put', key: k, value: fresh });
        return fresh;
      }
    };
  } catch (e) {
    await release();
    throw e;
  }
}
