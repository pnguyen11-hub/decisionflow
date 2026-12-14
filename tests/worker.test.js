import {aiFixture} from './ai-fixture.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DatabaseSync
} from 'node:sqlite';
import {
  limits
} from '../src/usage.js';
import {
  ResearchUsage, createWorker
} from '../src/worker.js';
import {
  ResearchError,
  tavily
} from '../src/providers.js';
import {
  readStream
} from '../public/lib/local-report.js';
const sampleOptions = [{
  name: 'Elm Apartment',
  url: 'https://homes.com/elm'
}, {
  name: 'Oak Apartment',
  url: 'https://homes.com/oak'
}];

function bindings(extra = {}) {
  const db = new DatabaseSync(':memory:');
  const storage = {
    sql: {
      exec(query, ...params) {
        const stmt = db.prepare(query);
        return {
          toArray: () => stmt.all(...params),
          ...(!query.startsWith('SELECT') && {
            result: stmt.run(...params)
          })
        };
      }
    },
    transactionSync(fn) {
      db.exec('BEGIN');
      try {
        const v = fn();
        db.exec('COMMIT');
        return v;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    }
  };
  const env = {
    DECISIONFLOW_AI_ACCOUNT_SNAPSHOT:JSON.stringify({used:0,freePlan:true,exclusive:true,checkedAt:new Date().toISOString()}),
    DECISIONFLOW_ACCESS_CODE: 'fixture-only',
    AI:{run:async(_,input)=>aiFixture(input)},
    TAVILY_API_KEY: 'fixture-only',
    ...extra
  };
  const ledger = new ResearchUsage({
    storage
  }, env);
  env.RESEARCH_USAGE = {
    idFromName: s => s,
    get: () => ({
      fetch: (u, opt) => ledger.fetch(new Request(u, opt))
    })
  };
  return env;
}
const request = (body = {
  action:"research", requestId:crypto.randomUUID(), options: sampleOptions
}, headers = {}, method = 'POST') => new Request('https://app.example/api/research', {
  method,
  headers: {
    Authorization: 'Bearer fixture-only',
    'Content-Type': 'application/json',
    ...headers
  },
  ...(method === 'POST' ? {
    body: JSON.stringify(body)
  } : {})
});
test('unauthorized, wrong origin, wrong method and missing shared guard cannot search', async () => {
  const w = createWorker(() => assert.fail()),
    env = bindings();
  assert.equal((await w.fetch(request({}, {
    Authorization: 'invalid'
  }), env)).status, 401);
  assert.equal((await w.fetch(request({}, {
    Origin: 'https://other.com'
  }), env)).status, 403);
  assert.equal((await w.fetch(request({}, {}, 'GET'), env)).status, 405);
  assert.equal((await w.fetch(request(), {
    ...env,
    RESEARCH_USAGE: null
  })).status, 503);
  assert.equal((await w.fetch(request({
    options: [{
      name: 'abc',
      url: 'https://127.0.0.1'
    }, {
      name: 'def'
    }]
  }), env)).status, 400);
  assert.equal((await w.fetch(request({
    junk: 'x'.repeat(4100)
  }), env)).status, 413);
});
test('health and retired prototype endpoint', async () => {
  const w = createWorker();
  assert.deepEqual(await (await w.fetch(new Request('https://app.example/api/health'), {})).json(), {
    status: 'ok',
    backend: true
  });
  assert.equal((await w.fetch(new Request('https://app.example/api/research-test'), {})).status, 410);
});
test('normal entry point streams actual progress and a cited report', async () => {
  let calls = 0;
  const w = createWorker(async ({
    option
  }) => {
    calls++;
    return [{
      title: option.name,
      url: option.url,
      content: 'Floor area: 550 sq ft.'
    }];
  });
  const stages = [],
    r = await readStream(await w.fetch(request(), bindings()), ev => stages.push(ev));
  assert.equal(calls, 4);
  assert.equal(r.rows.area.o2.value, 550);
  assert.equal(r.sources.length, 2);
  assert.deepEqual(stages.filter(s => s.stage.startsWith('Collected')).map(s => s.done), [1, 2, 3, 4]);
});
test('persistent reservations enforce the cap across Worker instances, including concurrent requests', async () => {
  let calls = 0;
  const env = bindings({
    MONTHLY_SEARCH_CAP: '8'
  });
  const res = await Promise.all([1, 2, 3].map(() => createWorker(async () => {
    calls++;
    return [];
  }).fetch(request(), env)));
  assert.deepEqual(res.map(x => x.status).sort(), [200, 409, 409]);
  await Promise.all(res.map(r => r.text()));
  assert.equal(calls, 4);
  assert.equal(limits({
    MONTHLY_SEARCH_CAP: 900000
  }).month, 800);
});
test('AI has a separate ceiling; reading report and priority changes spend nothing', async () => {
  let ai = 0;
  const env = bindings({
    DAILY_AI_CAP: '4',
    AI: {
      run: async (_,input) => {
        ai++;
        return aiFixture(input);
      }
    }
  });
  const w = createWorker(async ({
    option
  }) => [{
    title: option.name,
    url: option.url,
    content: 'Floor area: 550 sq ft.'
  }]);
  const a = await readStream(await w.fetch(request(), env), () => {}),
    b = await readStream(await w.fetch(request(), env), () => {});
  assert.equal(ai, 3);
  assert.ok(a.highlights.includes('s1'));
  assert.deepEqual(b.highlights, a.highlights);
});
test('provider error is readable, spent reservations are retained, secrets stay server-side', async () => {
  const env = bindings({
    MONTHLY_SEARCH_CAP: 4
  });
  const w = createWorker(async () => {
    throw new ResearchError('The search allowance is unavailable.', 429);
  });
  const res = await w.fetch(request(), env);
  await assert.rejects(readStream(res, () => {}), /allowance/);
  assert.equal((await w.fetch(request(), env)).status, 429);
});
test('upstream failure after evidence yields a partial report and stops the loop', async () => {
  let n = 0;
  const w = createWorker(async ({
    option
  }) => {
    if (n++) throw Error('private provider payload');
    return [{
      title: option.name,
      url: option.url,
      content: 'Floor area: 400 sq ft.'
    }];
  });
  const r = await readStream(await w.fetch(request(), bindings()), () => {});
  assert.equal(n, 2);
  assert.match(r.warnings.join(' '), /partial/);
  assert.ok(!JSON.stringify(r).includes('private provider'));
});
test('Tavily adapter uses only bounded basic searches at a fixed HTTPS endpoint', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url, 'https://api.tavily.com/search');
    const data = JSON.parse(opts.body);
    assert.equal(data.search_depth, 'basic');
    assert.equal(data.auto_parameters, false);
    assert.equal(data.include_raw_content, 'markdown');
    assert.equal(data.max_results, 4);
    return Response.json({
      results: []
    });
  });
  assert.deepEqual(await tavily({
    query: 'Elm',
    domains: []
  }, {
    TAVILY_API_KEY: 'mock'
  }), []);
  mock.mock.mockImplementation(async () => new Response('', {
    status: 432
  }));
  await assert.rejects(tavily({
    query: 'Elm',
    domains: []
  }, {}), /allowance/);
});

test('known DNS failures cost zero search allowance while an uncertain timeout stays charged', async t=>{
  let env=bindings();
  const w=createWorker(tavily);
  const mock=t.mock.method(globalThis,'fetch',async()=>{throw Object.assign(Error(),{cause:{code:'ENOTFOUND'}})});
  const attempt=async()=>readStream(await w.fetch(request(),env),()=>{});
  await assert.rejects(attempt(),/could not be reached/);
  const balance=async n=>(await env.RESEARCH_USAGE.get('shared-v1').fetch('https://usage/reserve',{method:'POST',body:JSON.stringify({phase:'start',count:n})})).status;
  // Lower the ceiling so the next reservation distinguishes one charge from zero.
  env.MONTHLY_SEARCH_CAP=8;
  assert.equal(await balance(8),200);
  env=bindings({MONTHLY_SEARCH_CAP:8});
  mock.mock.mockImplementation(async()=>{throw new DOMException('timeout','TimeoutError')});
  await assert.rejects(attempt(),/could not be reached/);
  assert.equal(await balance(8),429);
});

test('unexpected Search billing stops immediately and debits reported usage even with a rejected response',async t=>{
  let current,calls;
  t.mock.method(globalThis,'fetch',async()=>{calls++;return current;});
  for(const [status,credits] of [[200,2],[429,2],[429,1],[200,1.5],[200,'invalid']]){
    current=Response.json({usage:{credits},results:[]},{status});
    calls=0;
    const env=bindings({MONTHLY_SEARCH_CAP:4,DAILY_SEARCH_CAP:4});
    await assert.rejects(readStream(await createWorker(tavily).fetch(request(),env),()=>{}),/unexpected credit usage|rejected/);
    assert.equal(calls,1);
    const remaining=typeof credits==='number'?4-Math.ceil(credits):3;
    const balance=n=>env.RESEARCH_USAGE.get().fetch('https://usage/reserve',{
      method:'POST',body:JSON.stringify({phase:'start',count:n})});
    const blocked=await balance(remaining+1);
    assert.equal(blocked.status,429);
    assert.match((await blocked.json()).error,/Monthly Tavily credits.*Daily Tavily credits/);
    assert.equal((await balance(remaining)).status,200);
  }
});
test('independent Basic searches continue after a timeout, keep one uncertain credit and never retry the failed query',async t=>{
  const env=bindings({MONTHLY_SEARCH_CAP:4}),sent=[];
  const mock=t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(url,'https://api.tavily.com/search');
    const body=JSON.parse(opts.body);sent.push(body.query);
    if(sent.length===1)throw new DOMException('timeout','TimeoutError');
    const o=sampleOptions[body.query.includes('Elm')?0:1];
    return Response.json({results:[{title:o.name,url:o.url,content:'Floor area: 550 sq ft.'}],usage:{credits:1}});
  });
  const report=await readStream(await createWorker(tavily,{extractProvider:null}).fetch(request(),env),()=>{});
  assert.equal(sent.length,4);assert.equal(new Set(sent).size,4);
  const timeout=report.stages.find(s=>s.status.includes('timeout'));
  assert.equal(timeout.tavilyCredits,null);assert.equal(timeout.reservedCredits,1);
  assert.match(report.warnings.join(' '),/timed out.*will not be retried/);
  assert.ok(report.rows.area.o2.value!==null);
  const balance=await env.RESEARCH_USAGE.get('shared-v1').fetch('https://usage/reserve',{method:'POST',body:JSON.stringify({phase:'start',count:1})});
  assert.equal(balance.status,429);
});

import publicWorker from '../src/worker.js';
const publicEnv=extra=>bindings({
 DECISIONFLOW_AI_ACCOUNT_SNAPSHOT:undefined,DECISIONFLOW_ACCESS_CODE:undefined,
 PUBLIC_ORIGIN:'https://app.example',PUBLIC_RESEARCH:'on',WORKERS_PLAN:'free',TAVILY_PAYGO:'disabled',
 FREE_PLANS_CHECKED_AT:new Date().toISOString(),TURNSTILE_SITE_KEY:'0x'+'a'.repeat(22),TURNSTILE_SECRET:'private-test-secret',...extra
});
function publicRequest(extra={},headers={}){
 const r=request({action:'research',options:sampleOptions,requestId:crypto.randomUUID(),...extra},{
 origin:'https://app.example','sec-fetch-site':'same-origin','cf-connecting-ip':'192.0.2.5','x-turnstile':'token',...headers});
 r.headers.delete('Authorization');r.cf={};return r;
}
function fakePublic(t,account={},status=200){
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
   calls.push(url);
   if(url.endsWith('/siteverify'))return Response.json({success:opts.body.get('response')==='token',action:'research',hostname:'app.example'});
   if(url.endsWith('/usage'))return Response.json({account:{current_plan:'Researcher',plan_usage:0,plan_limit:1000,paygo_limit:0,paygo_usage:0,...account},key:{usage:0,limit:1000}});
   if(status!==200)return new Response('private-test-secret',{status});
   const o=sampleOptions[opts.body.includes('Elm')?0:1];
   return Response.json({results:[{title:o.name,url:o.url,content:'Floor area: 550 sq ft.'}],usage:{credits:1}});
 });
 return calls;
}
test('public worker enforces origin, operator switch, free plan, token and two options',async t=>{
 const calls=fakePublic(t);
 for(const cfg of [{PUBLIC_RESEARCH:'off'},{WORKERS_PLAN:'paid'},{TAVILY_PAYGO:'enabled'},{FREE_PLANS_CHECKED_AT:''},
    {FREE_PLANS_CHECKED_AT:new Date(Date.now()-7*86400000).toISOString()},
    {FREE_PLANS_CHECKED_AT:new Date(Date.now()+60000).toISOString()},{TURNSTILE_SECRET:''},{AI:null}])
 assert.equal((await publicWorker.fetch(publicRequest(),publicEnv(cfg))).status,403);
 for(const r of [publicRequest({action:'retry-analysis'}),publicRequest({options:[...sampleOptions,{name:'Third'}]}),publicRequest({},{origin:'https://other.example'}),publicRequest({},{'x-turnstile':'bad'}),publicRequest({},{'cf-connecting-ip':''})])
 assert.ok((await publicWorker.fetch(r,publicEnv())).status>=400);
 assert.ok(calls.every(u=>u.endsWith('/siteverify')));
});
test('public atomic daily counters serialize starts and stop duplicate, visitor and global overuse',async()=>{
 const stub=publicEnv().RESEARCH_USAGE.get();
 const post=data=>stub.fetch('https://usage/public',{method:'POST',body:JSON.stringify(data)});
 const start=visitor=>({visitor,id:crypto.randomUUID()});
 const group=Array.from({length:12},()=>start('a'));
 const responses=await Promise.all(group.map(post));
 assert.equal(responses.filter(r=>r.ok).length,1);
 const winner=group[responses.findIndex(r=>r.ok)];
 await post({...winner,finish:true});
 assert.equal((await post(winner)).status,429);
 for(let i=1;i<10;i++){
   const run=start(i===1?'a':'other'+i);
   assert.ok((await post(run)).ok);await post({...run,finish:true});
   assert.equal((await post(start('a'))).status,429);
 }
 assert.equal((await post(start('new'))).status,429);
});
test('a controlled release may tighten but never raise public admission or provider budgets',async()=>{
 const stub=publicEnv({PUBLIC_START_CAP:'1'}).RESEARCH_USAGE.get();
 const post=data=>stub.fetch('https://usage/public',{method:'POST',body:JSON.stringify(data)});
 const one={visitor:'a',id:crypto.randomUUID()};
 assert.ok((await post(one)).ok);
 assert.ok((await post({...one,finish:true})).ok);
 assert.equal((await post({visitor:'b',id:crypto.randomUUID(),startCap:10})).status,429);
 assert.equal(limits({PUBLIC_START_CAP:'invalid'}).starts,0);
 const over=limits(publicEnv({PUBLIC_START_CAP:'25',DAILY_AI_CAP:'60',DAILY_SEARCH_CAP:'600',MONTHLY_SEARCH_CAP:'1000'}));
 assert.deepEqual([over.starts,over.ai,over.day,over.month],[10,40,24,800]);
 const testLimits=limits(publicEnv({PUBLIC_START_CAP:'1',DAILY_AI_CAP:'4',DAILY_SEARCH_CAP:'8',MONTHLY_SEARCH_CAP:'600'}));
 assert.deepEqual([testLimits.starts,testLimits.ai,testLimits.day,testLimits.month],[1,4,8,600]);
});
test('public use fails closed on insufficient balance, no extra attempts or forwarded IP bypass',async t=>{
 const calls=fakePublic(t,{plan_usage:993}),env=publicEnv();
 for(let i=0;i<3;i++)assert.equal((await publicWorker.fetch(publicRequest({},{'x-forwarded-for':'192.0.2.'+i}),env)).status,i===2?429:503);
 assert.equal(calls.filter(u=>u.endsWith('/usage')).length,2);
 assert.equal(calls.filter(u=>u.endsWith('/search')).length,0);
});
test('public report works without private code or account reading',async t=>{
 const calls=fakePublic(t);let ai=0;
 const report=await readStream(await publicWorker.fetch(publicRequest(),publicEnv({AI:{run:async(_,input)=>{ai++;return aiFixture(input)}}})),()=>{});
 assert.ok(ai>0&&ai<=4);assert.ok(calls.length>2&&calls.length<=10);
 assert.equal(report.rows.area.o1.value,550);assert.equal(report.stages,undefined);
 assert.doesNotMatch(JSON.stringify(report),/private-test-secret|fixture-only/);
});
test('public receipts only include aggregate usage and fixed failure categories',async t=>{
 const log=[];
 t.mock.method(console,'info',(...items)=>log.push(items));
 t.mock.method(console,'warn',(...items)=>log.push(items));
 fakePublic(t);
 const env=publicEnv();
 await readStream(await publicWorker.fetch(publicRequest(),env),()=>{});
 assert.equal((await publicWorker.fetch(publicRequest({},{'x-turnstile':'invalid-token'}),env)).status,403);
 assert.equal(log.length,2);
 assert.deepEqual(Object.keys(JSON.parse(log[0][1])).sort(),['aiCalls','credits','neurons','outcome','uncertain']);
 assert.deepEqual(log[1],['decisionflow','security']);
 assert.doesNotMatch(JSON.stringify(log),/Elm|Oak|192\.0|secret|token|https:|fixture|Floor area/);
});
test('provider quota rejection stops without retry or secret exposure',async t=>{
 const calls=fakePublic(t,{},429);
 const body=await (await publicWorker.fetch(publicRequest(),publicEnv())).text();
 assert.equal(calls.filter(u=>u.endsWith('/search')).length,1);
 assert.doesNotMatch(body,/private-test-secret|fixture-only/);
});
test('public phone comparison uses one shared object call and never follows redirects', async t=>{
 const calls=fakePublic(t);
 const env=publicEnv(),stub=env.RESEARCH_USAGE.get(),routes=[];
 env.RESEARCH_USAGE.get=()=>({fetch:(url,init)=>{routes.push(url);return stub.fetch(url,init)}});
 const raw=await publicWorker.fetch(publicRequest({profile:'phone',options:[{name:'iPhone 16'},{name:'iPhone 17'}],
   interests:{owner:true,review:true,price:true}}),env);
 const report=await readStream(raw,()=>{});
 assert.deepEqual(routes,['https://usage/run']);
 assert.equal(calls[0],'https://challenges.cloudflare.com/turnstile/v0/siteverify');
 assert.equal(calls[1],'https://api.tavily.com/usage');
 assert.ok(calls.length>2&&calls.length<=10);
 assert.ok(report.workersAICalls>0&&report.workersAICalls<=4);
 for(const call of globalThis.fetch.mock.calls)assert.equal(call.arguments[1].redirect,'error');
 const config=await (await import('node:fs/promises')).readFile(new URL('../wrangler.toml',import.meta.url),'utf8');
 assert.match(config,/^compatibility_flags\s*=\s*\[.*"fetch_redirect_error"/m);
});
test('failed security verification leaves both public attempts and the provider budget untouched',async t=>{
 const env=publicEnv(),calls=fakePublic(t);
 for(let i=0;i<3;i++)assert.equal((await publicWorker.fetch(publicRequest({},{'x-turnstile':'bad'}),env)).status,403);
 assert.ok(calls.every(u=>u.endsWith('/siteverify')));
 for(let i=0;i<2;i++)await readStream(await publicWorker.fetch(publicRequest(),env),()=>{});
 assert.equal((await publicWorker.fetch(publicRequest(),env)).status,429);
});

test('health never returns duplicate keys, secrets or malformed site keys', async()=>{
 const req=new Request('https://app.example/api/health');
 const key=publicEnv().TURNSTILE_SITE_KEY;
 for(const cfg of [{TURNSTILE_SITE_KEY:key+key},{TURNSTILE_SITE_KEY:'x'.repeat(48)},{TURNSTILE_SECRET:key},{TAVILY_API_KEY:key}]){
  const response=await publicWorker.fetch(req,publicEnv(cfg));
  assert.deepEqual(await response.json(),{status:'ok',liveResearch:false});
 }
 assert.equal((await (await publicWorker.fetch(req,publicEnv())).json()).siteKey,key);
});

test('public research reallocates to the uncovered manufacturer, includes shared searches and reuses recovered specs',async t=>{
 const env=publicEnv(), searches=[];
 const options=[{name:'iPhone 16'},{name:'iPhone 17'}];
 const body={profile:'phone',options,interests:{price:true,owner:true,review:true}};
 t.mock.method(globalThis,'fetch',async(url,init)=>{
   if(url.endsWith('/siteverify'))return Response.json({success:true,hostname:'app.example',action:'research'});
   if(url.endsWith('/usage'))return Response.json({account:{current_plan:'Researcher',plan_usage:12,plan_limit:1000,paygo_limit:0,paygo_usage:0},key:{limit:null}});
   const req=JSON.parse(init.body);
   assert.ok(url.endsWith('/search'));
   searches.push(req);
   const second=req.query.includes('17');
   const model=second&&req.exact_match?'iPhone 12':options[Number(second)].name;
   const results=req.country?[{title:model+' - Tech Specs',url:'https://support.apple.com/en-us/'+model.slice(-2),
     raw_content:'# '+model+' - Tech Specs\n### Capacity^{1}\n* 256GB\n* 512GB\n### Dimensions\nWeight: 185 grams'}]:[];
   return Response.json({results,usage:{credits:1}});
 });
 const run=()=>publicWorker.fetch(publicRequest(body),env).then(r=>readStream(r,()=>{}));
 const report=await run();
 assert.equal(searches.length,8);
 assert.equal(new Set(searches.map(s=>s.query)).size,8);
 assert.ok(searches.slice(0,2).every(s=>s.exact_match&&s.country==='united states'&&!s.query.includes('en-US')));
 assert.deepEqual(searches.filter(s=>s.include_domains.includes('reddit.com')).map(s=>s.query.startsWith('"iPhone 16"')),[true]);
 assert.deepEqual(searches.filter(s=>s.country&&!s.exact_match).map(s=>s.query),['"iPhone 17" technical specifications']);
 assert.ok(searches.some(s=>s.query.includes('"iPhone 16" vs "iPhone 17" independent comparison')));
 assert.equal(report.rows.capacity.o2.value,256);
 assert.ok(!report.sources.some(s=>s.title.includes('12')));
 assert.ok(report.workersAICalls<=4);
 const again=await run();
 assert.equal(again.rows.capacity.o2.value,256);
 assert.equal(searches.length,8);
 const priced=searches.filter(s=>s.query.includes('buy price'));
 assert.equal(priced.length,2);
 assert.ok(priced.every(s=>s.exact_match&&s.country==='united states'&&s.auto_parameters===false&&s.search_depth==='basic'));
 assert.equal(searches.filter(s=>s.country&&!priced.includes(s)).length,3);
});
