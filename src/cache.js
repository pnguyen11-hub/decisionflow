import {cacheCandidates} from '../public/lib/research-plan.js';
import { collect, alreadyCovered } from './sources.js';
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
export async function prepareRun(stub, plan, options, profile, id, cacheOnly=false) {
  const post = async (route, data) => {
    const res = await stub.fetch('https://usage/' + route, { method: 'POST', body: JSON.stringify(data) });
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
    const jobs=[];
    for (const job of checkpoint?[]:cacheCandidates(options,profile)) {
      const k=await digest(['basic-full-v2',job.query.toLowerCase(),job.domains]);
      let hit=(await cache({op:'get',key:k})).value;
      if(!hit && job.query!==job.query.toLowerCase())
        hit=(await cache({op:'get',key:await digest(['basic-full-v2',job.query,job.domains])})).value;
      if(!hit) continue;
      jobs.push({...job,stage:'cached evidence'});
      entries.set(job.query,{k,hit});
    }
    if(cacheOnly && !jobs.length && legacyCheckpoint)checkpoint=legacyCheckpoint;
    if (!cacheOnly) for (const job of plan) {
      if (entries.has(job.query)) continue;
      const k = await digest(['basic-full-v2',job.query.toLowerCase(),job.domains]);
      jobs.push(job);
      entries.set(job.query,{k,hit:null});
    }
    if(cacheOnly && !jobs.length && !checkpoint?.sources?.length) throw Object.assign(Error('No saved public evidence for these options.'),{status:404});
    let count = 0;
    const known = [];
    for (const job of jobs) {
      if (alreadyCovered(job, known,profile)) continue;
      const { hit } = entries.get(job.query);
      if (hit) collect(hit.results, job.option, hit.retrieved, known, options);
      else count++;
    }
    const start = count ? await post('reserve', { phase: 'start', count }) : null;
    async function finish(contacted) {
      try {
        if (!contacted && start?.charged?.length) await post('refund', { charged: start.charged });
      } finally {
        await release();
      }
    }
    return {
      jobs, finish, retainedSources:checkpoint?.sources,
      saveEvidence:sources=>cache({op:"put",key:checkpointKey,value:{sources}}),
      cache,
      post,
      async retrieve(job, fetchResults) {
        const { k, hit } = entries.get(job.query);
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
