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
        // The production SQLite engine rejects patterns longer than 50 bytes.
        if(/\b(?:LIKE|GLOB) \?/.test(query)&&params.some(x=>typeof x==='string'&&Buffer.byteLength(x)>50))
          throw Error('LIKE or GLOB pattern too complex');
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
  Object.defineProperty(env,'testDB',{value:db});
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
test('cached reports and priority changes spend no additional AI calls', async () => {
  let ai = 0;
  const env = bindings({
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
    const env=bindings({MONTHLY_SEARCH_CAP:4});
    await assert.rejects(readStream(await createWorker(tavily).fetch(request(),env),()=>{}),/unexpected credit usage|rejected/);
    assert.equal(calls,1);
    const remaining=typeof credits==='number'?4-Math.ceil(credits):3;
    const balance=n=>env.RESEARCH_USAGE.get().fetch('https://usage/reserve',{
      method:'POST',body:JSON.stringify({phase:'start',count:n})});
    const blocked=await balance(remaining+1);
    assert.equal(blocked.status,429);
    assert.match((await blocked.json()).error,/Monthly Tavily credits/);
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
function fakePublic(t,account={},status=200,key={usage:0,limit:1000},fixtures=sampleOptions){
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
   calls.push(url);
   if(url.endsWith('/siteverify'))return Response.json({success:opts.body.get('response')==='token',action:'research',hostname:'app.example'});
   if(url.endsWith('/usage'))return Response.json({account:{current_plan:'Researcher',plan_usage:0,plan_limit:1000,paygo_limit:0,paygo_usage:0,...account},key});
   if(status!==200)return new Response('private-test-secret',{status});
   const o=fixtures[opts.body.includes('Elm')?0:1];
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
const postLedger=(env,route,data={})=>env.RESEARCH_USAGE.get().fetch('https://usage/'+route,
  {method:'POST',body:JSON.stringify(data)});
async function health(env,ip='192.0.2.5'){
  const req=new Request('https://app.example/api/health',{headers:{'cf-connecting-ip':ip}});
  req.cf={};
  const response=await publicWorker.fetch(req,env);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const data=await response.json();
  assert.ok(Object.keys(data).every(k=>['status','siteKey','liveResearch','message'].includes(k)));
  assert.equal(!!data.siteKey,data.liveResearch);
  return data;
}
const clock=t=>t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-15T02:00:00Z')});
const readBucket=(env,name)=>env.testDB.prepare('SELECT n FROM usage WHERE bucket=?').get(name)?.n;
const seed=(env,name,value)=>env.testDB.prepare('INSERT INTO usage VALUES(?,?,?)').run(name,value,Date.now()+86400000);
test('legacy site and network windows never block new starts or get renewed',async t=>{
 clock(t);
 const env=publicEnv({TEN_MINUTE_RUN_CAP:'0'});
 seed(env,'m2026-12',8);
 const network='a'.repeat(64),window='w'+Math.floor(Date.now()/600000);
 const markers=[window,'pub:burst:'+network+':'+crypto.randomUUID(),'pub:burst:'+network+':'+crypto.randomUUID()];
 markers.forEach((key,i)=>seed(env,key,i===0?3:1));
 const old=()=>env.testDB.prepare("SELECT * FROM usage WHERE bucket LIKE 'w%' OR bucket LIKE 'pub:burst:%' ORDER BY bucket").all();
 const before=old();
 for(const visitor of [network,network,network,'b'.repeat(64),network]){
   const id=crypto.randomUUID();
   assert.equal((await health(env)).liveResearch,true);
   assert.ok((await postLedger(env,'public',{visitor,probe:true})).ok);
   assert.ok((await postLedger(env,'public',{visitor,id})).ok);
   await postLedger(env,'public',{id,finish:true});
 }
 assert.deepEqual(old(),before);
 assert.equal(readBucket(env,'m2026-12'),8);
});
test('simultaneous starts serialize, release immediately and block only the duplicate request',async t=>{
 clock(t);
 const env=publicEnv();
 const post=data=>postLedger(env,'public',data);
 const start=visitor=>({visitor,id:crypto.randomUUID()});
 const group=Array.from({length:12},()=>start('a'));
 const responses=await Promise.all(group.map(post));
 assert.equal(responses.filter(r=>r.ok).length,1);
 for(const blocked of responses.filter(r=>!r.ok)){
   assert.equal(blocked.status,409);
   assert.equal((await blocked.json()).reason,'busy');
 }
 const winner=group[responses.findIndex(r=>r.ok)];
 assert.match((await health(env)).message,/running.*as soon as it finishes/);
 await post({...winner,finish:true});
 for(const run of group.filter(item=>item!==winner)){
   assert.equal((await health(env)).liveResearch,true);
   assert.ok((await post(run)).ok);
   assert.equal((await (await post({...winner,visitor:'b'})).json()).reason,'duplicate');
   await post({...run,finish:true});
 }
 assert.equal((await post(winner)).status,409);
 assert.ok((await post(start('new'))).ok);
});
test('back-to-back public comparisons on shared Wi-Fi stop at the AI budget, not a recent start count',async t=>{
 clock(t);
 const env=publicEnv({TEN_MINUTE_RUN_CAP:'0',PUBLIC_START_CAP:'1',DAILY_AI_CAP:'4',DAILY_SEARCH_CAP:'8',MONTHLY_SEARCH_CAP:'600'});
 const options=structuredClone(sampleOptions);
 const calls=fakePublic(t,{},200,{limit:null},options);
 const day=Math.floor(Date.now()/86400000);
 seed(env,'pub:all:'+day,10);
 seed(env,'d2026-12-15',24);
 seed(env,'m2026-12',8);
 for(let i=0;i<12;i++){
   assert.equal((await health(env)).liveResearch,true);
   options.forEach((o,j)=>o.name=sampleOptions[j].name+' '+(i+1));
   const result=await publicWorker.fetch(publicRequest({options}),env);
   assert.equal(result.status,200);
   const report=await readStream(result,()=>{});
   assert.equal(report.rows.area.o1.value,550);
 }
 assert.equal((await publicWorker.fetch(publicRequest(),env)).status,429);
 assert.equal(calls.filter(u=>u.endsWith('/siteverify')).length,13);
 assert.equal(calls.filter(u=>u.endsWith('/usage')).length,12);
 assert.equal(calls.filter(u=>u.endsWith('/search')).length,48);
 assert.equal(readBucket(env,'pub:all:'+day),22);
 assert.equal(readBucket(env,'d2026-12-15'),72);
 assert.equal(readBucket(env,'m2026-12'),56);
 const {allowance}=await (await postLedger(env,'ai-status')).json();
 assert.equal(allowance.ai.used,36);
 assert.match((await health(env)).message,/daily AI/);
 assert.equal(allowance.ai.remaining,null);
 assert.equal(allowance.aiNeurons.reservedNeurons,0);
});
test('only the monthly search cap applies to the public ledger, private limits are unchanged',()=>{
 const env=publicEnv({PUBLIC_START_CAP:'0',DAILY_AI_CAP:'0',DAILY_SEARCH_CAP:'0',MONTHLY_SEARCH_CAP:'1000',TEN_MINUTE_RUN_CAP:9});
 assert.deepEqual(limits(env),{month:600});
 assert.deepEqual(limits({...env,MONTHLY_SEARCH_CAP:12,TEN_MINUTE_RUN_CAP:0}),{month:12});
 assert.deepEqual(limits({...env,MONTHLY_SEARCH_CAP:'bad',TEN_MINUTE_RUN_CAP:-1}),{month:0});
 assert.deepEqual(limits({}),{month:800,window:3});
 assert.deepEqual(limits({TEN_MINUTE_RUN_CAP:1}),{month:800,window:1});
});
test('refreshes, availability checks and demo assets never spend or reserve research capacity',async t=>{
 clock(t);
 const calls=fakePublic(t);
 const env=publicEnv({ASSETS:{fetch:()=>new Response('static')},AI:{run:()=>assert.fail('unexpected inference')}});
 seed(env,'m2026-12',592);
 const rows=()=>env.testDB.prepare('SELECT * FROM usage ORDER BY bucket').all();
 const state=async()=>({usage:rows(),allowance:(await (await postLedger(env,'ai-status')).json()).allowance});
 const idle=await state();
 for(let i=0;i<6;i++){
   for(const path of ['/','/#new','/#demo','/#archive/overview','/lib/demo.js']){
     const r=await publicWorker.fetch(new Request('https://app.example'+path),env);
     assert.equal(await r.text(),'static');
   }
   assert.equal((await health(env)).liveResearch,true);
 }
 assert.deepEqual(await state(),idle);
 const id=crypto.randomUUID();
 assert.ok((await postLedger(env,'public',{visitor:'a'.repeat(64),id})).ok);
 const snapshot={tavily:{limit:1000,remaining:408,resetAt:'2027-01-01T00:00:00Z'}};
 assert.ok((await postLedger(env,'public-budget',{id,snapshot})).ok);
 const active=await state();
 assert.equal(active.allowance.ai.reserved,4);
 for(let i=0;i<5;i++)assert.match((await health(env)).message,/running/);
 assert.deepEqual(await state(),active);
 await postLedger(env,'ai-release',{sessionId:id});
 await postLedger(env,'public',{id,finish:true});
 assert.equal((await health(env)).liveResearch,true);
 assert.deepEqual((await state()).allowance,idle.allowance);
 assert.equal(readBucket(env,'m2026-12'),592);
 assert.deepEqual(calls,[]);
});
test('live availability is non-consuming and observes the full search ceiling including prior usage',async t=>{
 clock(t);
 const calls=fakePublic(t),env=publicEnv();
 seed(env,'m2026-12',592);
 for(let i=0;i<4;i++)assert.equal((await health(env)).liveResearch,true);
 assert.equal(calls.length,0);
 await readStream(await publicWorker.fetch(publicRequest(),env),()=>{});
 assert.equal(readBucket(env,'m2026-12'),596);
 assert.equal(env.testDB.prepare("SELECT count(*) AS n FROM usage WHERE bucket LIKE 'pub:hold:%'").get().n,0);
 assert.match((await health(env)).message,/monthly search/);
 assert.equal((await publicWorker.fetch(publicRequest(),env)).status,429);
 assert.equal(calls.filter(u=>u.endsWith('/usage')).length,1);
 assert.equal(calls.filter(u=>u.endsWith('/search')).length,4);
});
test('insufficient account capacity blocks before AI or search and suppresses repeated checks',async t=>{
 const calls=fakePublic(t,{plan_usage:793}),env=publicEnv({AI:{run:()=>assert.fail()}});
 for(let i=0;i<3;i++)assert.equal((await publicWorker.fetch(publicRequest({},{'x-forwarded-for':'192.0.2.'+i}),env)).status,429);
 assert.equal(calls.filter(u=>u.endsWith('/usage')).length,1);
 assert.equal(calls.filter(u=>u.endsWith('/search')).length,0);
 assert.match((await health(env)).message,/monthly search/);
});
test('safe account boundary admits exactly one full hold even with delayed provider totals',async t=>{
 const calls=fakePublic(t,{plan_usage:792}),env=publicEnv();
 await readStream(await publicWorker.fetch(publicRequest(),env),()=>{});
 assert.equal((await health(env)).liveResearch,false);
 assert.equal((await publicWorker.fetch(publicRequest(),env)).status,429);
 assert.equal(calls.filter(u=>u.endsWith('/usage')).length,1);
});
test('key balance below eight or a provider limit below plan size blocks safely',async t=>{
 for(const [account,key] of [[{},{usage:93,limit:100}],[{plan_limit:100,plan_usage:93},{limit:null}]]){
   const calls=fakePublic(t,account,200,key),env=publicEnv();
   assert.equal((await publicWorker.fetch(publicRequest(),env)).status,429);
   assert.deepEqual(calls.map(u=>u.split('/').pop()),['siteverify','usage']);
   assert.equal((await health(env)).liveResearch,false);
   t.mock.restoreAll();
 }
});
test('missing verification or paid overage pauses briefly without leaking a balance or making a paid request',async t=>{
 clock(t);
 const account={paygo_limit:1},calls=fakePublic(t,account),env=publicEnv();
 assert.equal((await publicWorker.fetch(publicRequest(),env)).status,503);
 assert.match((await health(env)).message,/could not be verified/);
 assert.equal(calls.length,2);
 t.mock.timers.tick(60001);
 account.paygo_limit=0;
 await readStream(await publicWorker.fetch(publicRequest(),env),()=>{});
 assert.equal(calls.filter(u=>u.endsWith('/usage')).length,2);
});
test('public AI stops before research when 476 Neurons no longer fit, including the UTC reset guard',async t=>{
 clock(t);
 const env=publicEnv({DECISIONFLOW_AI_ACCOUNT_SNAPSHOT:JSON.stringify({used:7525,freePlan:true,exclusive:true,checkedAt:new Date().toISOString()})});
 const calls=fakePublic(t);
 assert.match((await health(env)).message,/daily AI/);
 assert.equal((await publicWorker.fetch(publicRequest(),env)).status,429);
 assert.ok(calls.every(u=>u.endsWith('/siteverify')));
 t.mock.timers.tick(Date.parse('2026-12-15T23:59:30Z')-Date.now());
 assert.match((await health(env)).message,/reset/);
 t.mock.timers.tick(31000);
 assert.equal((await health(env)).liveResearch,true);
});
test('full holds commit together, reject unowned transfers and never refund uncertain calls',async t=>{
 clock(t);
 const env=publicEnv({MONTHLY_SEARCH_CAP:8}),id=crypto.randomUUID(),visitor='a';
 const post=(route,data)=>postLedger(env,route,data);
 const snapshot={tavily:{limit:1000,remaining:863,resetAt:'2027-01-01T00:00:00Z'}};
 assert.ok((await post('public',{id,visitor})).ok);
 env.testDB.exec("CREATE TRIGGER fail_hold BEFORE INSERT ON usage WHEN NEW.bucket LIKE 'pub:hold:%' BEGIN SELECT RAISE(ABORT,'test hold rollback'); END");
 await assert.rejects(post('public-budget',{id,snapshot}),/test hold rollback/);
 assert.equal(env.testDB.prepare('SELECT count(*) AS n FROM df_ai_slots').get().n,0);
 assert.equal(readBucket(env,'pub:hold:'+id),undefined);
 env.testDB.exec('DROP TRIGGER fail_hold');
 const held=await (await post('public-budget',{id,snapshot})).json();
 assert.equal(held.slots.length,4);
 assert.equal(held.slots.reduce((total,x)=>total+x.estimate,0),476);
 assert.equal(readBucket(env,'pub:hold:'+id),8);
 assert.equal((await post('public-budget',{id,snapshot})).status,409);
 const spend=sessionId=>post('reserve',{phase:'search',count:1,sessionId});
 assert.equal((await spend(crypto.randomUUID())).status,429);
 assert.ok((await spend(id)).ok);
 assert.equal(readBucket(env,'pub:hold:'+id),7);
 assert.equal(readBucket(env,'m2026-12'),1);
 assert.ok((await post('ai-dispatch',{sessionId:id,key:'readiness'})).ok);
 t.mock.timers.tick(600001);
 assert.equal((await spend(id)).status,429);
 assert.equal(readBucket(env,'m2026-12'),1);
 assert.match((await health(env)).message,/monthly search/);
 const {allowance}=await (await post('ai-status')).json();
 assert.equal(allowance.aiNeurons.reservedNeurons,0);
 assert.equal(allowance.aiNeurons.uncertainNeurons,held.slots[0].estimate);
});
test('a failed readiness check releases only unused holds, and a duplicate cannot repeat it',async t=>{
 clock(t);
 const calls=fakePublic(t),env=publicEnv({AI:{run:async()=>{throw Error('private-test-secret');}}});
 const requestId=crypto.randomUUID();
 const res=await publicWorker.fetch(publicRequest({requestId}),env);
 await assert.rejects(readStream(res,()=>{}),/AI readiness failed/);
 assert.equal((await publicWorker.fetch(publicRequest({requestId}),env)).status,409);
 assert.equal(readBucket(env,'pub:hold:'+requestId),undefined);
 assert.equal(readBucket(env,'m2026-12'),undefined);
 assert.equal((await health(env)).liveResearch,true);
 const {allowance}=await (await postLedger(env,'ai-status')).json();
 assert.ok(allowance.aiNeurons.uncertainNeurons>0);
 assert.equal(allowance.aiNeurons.reservedNeurons,0);
 assert.equal(calls.filter(u=>u.endsWith('/search')).length,0);
 assert.equal(calls.filter(u=>u.endsWith('/usage')).length,1);
});
test('provider credit lag cannot restore a previously observed account or key limit',async t=>{
 clock(t);
 const key={limit:200,usage:188},account={plan_usage:788},calls=fakePublic(t,account,200,key);
 const env=publicEnv();
 await readStream(await publicWorker.fetch(publicRequest(),env),()=>{});
 assert.equal((await health(env)).liveResearch,true);
 key.usage=0;account.plan_usage=0;
 const options=sampleOptions.map(o=>({...o,name:o.name+' annex'}));
 await readStream(await publicWorker.fetch(publicRequest({options}),env),()=>{});
 assert.equal(readBucket(env,'pub:ceiling:2026-12'),12);
 assert.match((await health(env)).message,/monthly search/);
 assert.equal(calls.filter(u=>u.endsWith('/usage')).length,2);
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
test('invalid challenges and replays target only those requests, never the shared network',async t=>{
 clock(t);
 const env=publicEnv(),calls=fakePublic(t);
 const requestId='abcdef01-1234-4abc-8def-123456789abc';
 for(let i=0;i<5;i++)assert.equal((await publicWorker.fetch(publicRequest({requestId},{'x-turnstile':'bad'}),env)).status,403);
 assert.equal((await publicWorker.fetch(publicRequest({requestId},{'cf-worker':'other.example'}),env)).status,403);
 assert.equal((await publicWorker.fetch(publicRequest({requestId:[requestId]}),env)).status,400);
 assert.ok(calls.every(u=>u.endsWith('/siteverify')));
 assert.equal(env.testDB.prepare('SELECT count(*) AS n FROM usage').get().n,0);
 await readStream(await publicWorker.fetch(publicRequest({requestId}),env),()=>{});
 for(const id of [requestId,requestId.toUpperCase()]){
   const res=await publicWorker.fetch(publicRequest({requestId:id},{'cf-connecting-ip':'192.0.2.7'}),env);
   assert.equal(res.status,409);
   assert.match((await res.json()).error,/already been submitted/);
 }
 assert.equal(calls.filter(u=>u.endsWith('/usage')).length,1);
 assert.equal((await health(env)).liveResearch,true);
 await readStream(await publicWorker.fetch(publicRequest(),env),()=>{});
 assert.equal(calls.filter(u=>u.endsWith('/usage')).length,2);
 assert.equal(readBucket(env,'pub:all:'+Math.floor(Date.now()/86400000)),2);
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
