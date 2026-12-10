import {aiFixture} from './ai-fixture.js';
import test from 'node:test';
import { PrivateUsage, privateCaps } from '../scripts/private-usage.js';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  rmSync
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  freeSearchBudget,
  privateResearch
} from '../scripts/private-research.js';
import {
  profileFor,
  profiles,
  criteriaFor
} from '../public/lib/domain.js';
import {
  evaluate,
  readValue
} from '../public/lib/evidence.js';
import {
  readStream
} from '../public/lib/local-report.js';

const usage = {
  account: {
    current_plan: 'Researcher',
    plan_usage: 12,
    plan_limit: 1000,
    paygo_usage: 0,
    paygo_limit: 0
  },
  key: {
    usage: 12,
    limit: null
  }
};
const config = {
  DECISIONFLOW_AI_ACCOUNT_SNAPSHOT:JSON.stringify({used:0,freePlan:true,exclusive:true,checkedAt:new Date().toISOString()}),
  DECISIONFLOW_FREE_ONLY: '1',
  TAVILY_API_KEY: 'mock-tavily',
  CLOUDFLARE_ACCOUNT_ID: '1'.repeat(32),
  CLOUDFLARE_AI_TOKEN: 'mock-cf'
};
const options = [{
  name: 'iPhone 15'
}, {
  name: 'iPhone 16'
}];
test('select criteria by product and use a common profile for mixed hardware', () => {
  const cases = [
    [
      ['iPhone 15', 'iPhone 16 Pro'], 'phone'
    ],
    [
      ['Pixel 9', 'Samsung Galaxy S24 Ultra'], 'phone'
    ],
    [
      ['Galaxy Tab S9', 'iPad Pro'], 'tablet'
    ],
    [
      ['MacBook Air 13-inch M4', 'Galaxy Book 4'], 'laptop'
    ],
    [
      ['AirPods Pro 2', 'Sony WH-1000XM5'], 'headphones'
    ],
    [
      ['Apple Watch SE', 'Galaxy Watch 7'], 'wearable'
    ],
    [
      ['Sony Bravia TV', 'LG monitor'], 'television'
    ],
    [
      ['iPhone 15', 'MacBook Air'], 'electronics'
    ]
  ];
  for (const [names, type] of cases) assert.equal(profileFor(names), type);
  assert.ok(!profiles.phone.includes('thunderbolt') && !profiles.phone.includes('ssd'));
  assert.ok(profiles.laptop.includes('ssd') && !profiles.laptop.includes('thunderbolt'));
  assert.ok(criteriaFor('laptop', ['MacBook Air 13-inch M4', 'MacBook Pro 14-inch M4']).includes('thunderbolt'));
  assert.ok(!criteriaFor('laptop', ['MacBook Air 13-inch M4', 'MacBook Pro 14-inch M4 Max']).includes('thunderbolt'));
});
test('phone measurements keep playback methods and units separate', () => {
  assert.equal(readValue('grams', 'Weight: 171 grams (6.03 ounces)'), 171);
  assert.equal(readValue('playback', 'Video playback: Up to 22 hours'), 22);
  assert.equal(readValue('playback', 'Video playback (streamed): Up to 18 hours'), null);
  assert.equal(readValue('display', '6.1-inch (diagonal) all-screen OLED display'), 6.1);
  assert.equal(readValue('capacity', 'Available in 128, 256 and 512 GB'), null);
  const src = {
    id: 's1',
    optionId: 'o1',
    title: 'iPhone 16 - Technical Specifications',
    category: 'Official',
    excerpt: 'iPhone 16 Pro. Weight: 199 grams.'
  };
  assert.equal(evaluate([{
    id: 'o1',
    name: 'iPhone 16'
  }], 'phone', [src], new Date().toISOString()).grams.o1.value, null);
});
test('free gate blocks paid plans, exhausted balances, paygo, and unavailable usage', async () => {
  assert.equal(await freeSearchBudget(config, 8, async () => Response.json({
    ...usage, account: { ...usage.account, paygo_limit: null }
  })), null);
  for (const [field, value] of [
      ['current_plan', 'Bootstrap'],
      ['plan_usage', 999],
      ['paygo_limit', 12],
      ['paygo_limit', undefined],
      ['paygo_limit', -1],
      ['paygo_usage', 'unknown'],
      ['plan_limit', null]
    ]) {
    assert.ok(await freeSearchBudget(config, 8, async () => Response.json({
      ...usage,
      account: {
        ...usage.account,
        [field]: value
      }
    })));
  }
  assert.ok(await freeSearchBudget(config, 8, async () => new Response('', {
    status: 401
  })));
  assert.ok(await freeSearchBudget(config, 8, async () => {
    throw Error('secret provider error');
  }));
});
test('Apple phone specs retain grams and the main camera with exact source quotes', () => {
  const options = [{id: 'o1', name: 'iPhone 16'}];
  const src = {
    id: 's1', optionId: 'o1', category: 'Official', title: 'iPhone 16 - Tech Specs',
    excerpt: 'Weight: 6.00 ounces (170 grams)\n48MP Fusion Main: 26 mm, ƒ/1.6 aperture, sensor-shift stabilization\n12MP Ultra Wide: 13 mm, ƒ/2.2 aperture'
  };
  const rows = evaluate(options, 'phone', [src], new Date().toISOString());
  assert.equal(rows.grams.o1.value, 170);
  assert.equal(rows.camera.o1.value, 48);
  assert.equal(rows.camera.o1.claims[0].quote, '48MP Fusion Main: 26 mm');
  assert.equal(readValue('camera', '48MP Main: 26 mm'), 48);
  assert.equal(readValue('camera', '12MP Ultra Wide: 13 mm'), null);
  assert.equal(readValue('grams', 'Shipping weight: 6.00 ounces (170 grams)'), null);
});
test('private Worker uses both providers from two names, overrides stale device criteria and persists the budget', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'df-qa-'));
  t.after(() => rmSync(dir, {
    recursive: true,
    force: true
  }));
  const env = {
    ...config,
    DECISIONFLOW_USAGE_DB: path.join(dir, 'usage.sqlite')
  };
  let searches = 0,
    ai = 0;
  const call = async (url, init) => {
    if (url === 'https://api.tavily.com/usage') {
      assert.equal(init.headers.Authorization, 'Bearer mock-tavily');
      return Response.json(usage);
    }
    assert.match(url, /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/[\da-f]{32}\/ai\/run\/@cf\//);
    assert.equal(init.headers.Authorization, 'Bearer mock-cf');
    assert.equal(init.redirect, 'error');
    ai++;
    return Response.json({
      success: true,
      result: aiFixture(JSON.parse(init.body))
    });
  };
  const search = async ({
    option
  }) => {
    searches++;
    return [{
      title: option.name + ' - Technical Specifications',
      url: 'https://support.apple.com/' + option.id,
      content: 'Weight: 171 grams; Video playback: Up to 22 hours.'
    }];
  };
  const run = () => privateResearch(JSON.stringify({
    action:'research',requestId:crypto.randomUUID(),options,
    profile: 'device'
  }), env, {
    call,
    search
  });
  for (let i = 0; i < 6; i++) {
    const report = await readStream(await run(), () => {});
    assert.equal(report.profile, 'phone');
    assert.equal(report.rows.grams.o1.value, 171);
    assert.ok(report.highlights.every(id=>report.sources.some(s=>s.id===id)));
    assert.equal(report.allowance.day.remaining, privateCaps.day - 4);
    assert.doesNotMatch(JSON.stringify(report), /mock-tavily|mock-cf|Thunderbolt/);
  }
  assert.equal((await run()).status,200);
  assert.equal(searches,4);
  assert.equal(ai,3);
});
test('unconfigured private preview does not call either provider', async () => {
  const response = await privateResearch('{}', {}, {
    call: () => assert.fail(),
    search: () => assert.fail()
  });
  assert.equal(response.status, 503);
});

function privateTestEnv(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'df-usage-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { ...config, DECISIONFLOW_USAGE_DB: path.join(dir, 'usage.sqlite') };
}
test('preserves legacy counters, admits the formerly blocked day and resets each precise UTC period', t => {
  const env = privateTestEnv(t);
  let now = Date.parse('2026-12-08T19:43:19Z');
  const ledger = new PrivateUsage(env.DECISIONFLOW_USAGE_DB, () => now);
  const db = new DatabaseSync(env.DECISIONFLOW_USAGE_DB);
  db.exec('CREATE TABLE usage (bucket TEXT PRIMARY KEY, n INTEGER NOT NULL, until_ms INTEGER NOT NULL)');
  const insert = db.prepare('INSERT INTO usage VALUES(?,?,?)');
  insert.run('d2026-12-08', 16, Date.parse('2026-12-09T00:00:00Z'));
  insert.run('m2026-12', 16, Date.parse('2027-01-01T00:00:00Z'));
  db.close();
  const needed = { day: 8, month: 8, window: 1 };
  const start = ledger.change(needed, {window: 1});
  assert.deepEqual(start.blocked, []);
  assert.equal(start.allowance.day.remaining, 104);
  const old = ledger.change({day: 1, month: 1}, {day: 1, month: 1});
  now = Date.parse('2026-12-09T00:00:00Z');
  ledger.change({day: 1, month: 1}, {day: 1, month: 1});
  ledger.refund(old.charged);
  const info = ledger.change().allowance;
  assert.equal(info.day.remaining, 119);
  assert.equal(info.month.remaining, 783);
  assert.equal(info.day.resetAt, '2026-12-10T00:00:00.000Z');
  now = Date.parse('2027-01-01T00:00:00Z');
  assert.equal(ledger.change().allowance.month.remaining, 800);
});
test('rejected, unknown and unattempted private calls are accounted separately', async t => {
  const env = privateTestEnv(t);
  const ledger = new PrivateUsage(env.DECISIONFLOW_USAGE_DB);
  const optionsJSON = () => JSON.stringify({action:'research',requestId:crypto.randomUUID(),options});
  const before = ledger.change().allowance;
  const bad = () => Response.json({...usage, account:{...usage.account, plan_usage:999}});
  const denied = await privateResearch(optionsJSON(), env, { call:bad, search:()=>assert.fail() });
  assert.equal(denied.status, 429);
  assert.equal((await denied.json()).allowance.tavily.remaining, 1);
  assert.equal(ledger.change().allowance.window.remaining, before.window.remaining);
  const call = async (url,init) => url.endsWith("/usage")?Response.json(usage):Response.json({success:true,result:{response:aiFixture(JSON.parse(init.body)).response}});
  for (const rejected of [true, false]) {
    const search = async () => { throw Object.assign(Error('fixture'), { rejectedBeforeSearch:rejected }); };
    const resp = await privateResearch(optionsJSON(), env, { call, search });
    await assert.rejects(readStream(resp, () => {}), error =>
      error.allowance.day.remaining === before.day.remaining - (rejected ? 0 : 1));
  }
  const info = ledger.change().allowance;
  assert.equal(info.window.remaining, before.window.remaining - 2);
  assert.equal(info.ai.remaining, before.ai.remaining-2);
  assert.equal(info.month.remaining, before.month.remaining - 1);
});

test('a partial report spends only the successful searches and returns a rejected AI call', async t => {
  const env = privateTestEnv(t);
  let count = 0;
  const call = async (url,init) => url.endsWith('/usage') ? Response.json(usage) : JSON.parse(init.body).max_tokens===80 ? Response.json({success:true,result:{response:aiFixture(JSON.parse(init.body)).response}}):new Response('', {status: 403});
  const search = async ({option}) => {
    if (count++ === 1) throw Object.assign(Error('rejected'), {rejectedBeforeSearch: true});
    return [{title: option.name, url:'https://apple.com/iphone', content:'Weight: 171 grams.'}];
  };
  const report = await readStream(await privateResearch(JSON.stringify({action:"research",requestId:crypto.randomUUID(),options}), env, {call, search}), () => {});
  assert.equal(report.sources.length, 1);
  assert.match(report.warnings.join(' '), /partial/);
  assert.equal(report.allowance.day.remaining, 119);
  assert.equal(report.allowance.ai.remaining, privateCaps.ai-1);
});

test('checking balance or sending unsigned input contacts neither provider; replay is blocked', async t => {
  const env=privateTestEnv(t);
  let requests=0;
  const fake={call:async(url,init)=>{requests++;return url.endsWith("/usage")?Response.json(usage):Response.json({success:true,result:{response:aiFixture(JSON.parse(init.body)).response}})}, search:async()=>{requests++;return []}};
  for(const body of [{action:'allowance'},{options},{action:'research',requestId:'invalid',options}]) {
    const response=await privateResearch(JSON.stringify(body),env,fake);
    assert.equal(response.status,body.action==='allowance'?200:400);
  }
  assert.equal(requests,0);
  const body=JSON.stringify({action:'research',requestId:crypto.randomUUID(),options});
  await readStream(await privateResearch(body,env,fake),()=>{});
  const before=requests;
  assert.equal((await privateResearch(body,env,fake)).status,409);
  assert.equal(requests,before);
});
test('an interrupted run keeps the completed raw lookup and retries only missing evidence', async t=>{
  const env=privateTestEnv(t);
  const counts=new Map();
  let first=true;
  const search=async job=>{
    counts.set(job.query,1+(counts.get(job.query)||0));
    if(first && counts.size===2) throw Object.assign(Error('fixture rejection'),{rejectedBeforeSearch:true});
    return [{title:job.option.name,url:'https://apple.com/'+job.option.id,content:'Weight: 171 grams'}];
  };
  const call=async (url,init)=>url.endsWith('/usage')?Response.json(usage):Response.json({success:true,result:{response:aiFixture(JSON.parse(init.body)).response}});
  const run=async()=>readStream(await privateResearch(JSON.stringify({action:'research',requestId:crypto.randomUUID(),options}),env,{search,call}),()=>{});
  assert.equal((await run()).sources.length,1);
  first=false;
  assert.equal((await run()).sources.length,2);
  assert.deepEqual([...counts.values()].slice(0,2),[1,2]);
  assert.equal(new PrivateUsage(env.DECISIONFLOW_USAGE_DB).change().allowance.day.remaining,116);
});

test('cache expires on schedule and hits preserve their original evidence date',t=>{
  const env=privateTestEnv(t);
  let now=Date.parse('2026-12-08T20:00:00Z');
  const ledger=new PrivateUsage(env.DECISIONFLOW_USAGE_DB,()=>now);
  const hit={retrieved:new Date(now).toISOString(),results:[]};
  ledger.cache({op:'put',key:'test',value:hit});
  now+=6*86400000;
  assert.deepEqual(ledger.cache({op:'get',key:'test'}).value,hit);
  now+=86400000;
  assert.equal(ledger.cache({op:'get',key:'test'}).value,null);
});

test('unavailable AI or malformed readiness JSON blocks every Tavily search', async t=>{
  for(const response of [()=>new Response('',{status:503}),()=>Response.json({success:true,result:{response:'incomplete {'}})]) {
    const env=privateTestEnv(t), stats={searches:0};
    const call=async (url,init)=>url.endsWith('/usage')?Response.json(usage):response();
    const result=await privateResearch(JSON.stringify({action:'research',requestId:crypto.randomUUID(),options}),env,{call,stats,search:()=>assert.fail('search before ready')});
    await assert.rejects(readStream(result,()=>{}),/readiness check failed/);
    assert.equal(stats.searches,0);
    assert.equal(stats.stages.length,1);
    assert.equal(stats.stages[0].status,'failed');
    assert.equal(stats.stages[0].tavilyCredits,0);
    assert.ok(stats.stages[0].reason);
  }
});
test('failed analysis leaves raw evidence for an offline replay with no service calls',async t=>{
  const env=privateTestEnv(t),stats={searches:0};
  const call=async (url,init)=>url.endsWith('/usage')?Response.json(usage):Response.json({success:true,result:{response:JSON.parse(init.body).max_tokens===80?{status:"ready",facts:[]}:'broken {'}});
  const search=async({option})=>Object.assign([{title:option.name,url:'https://apple.com/'+option.id,content:'Weight: 170 grams; Video playback: Up to 22 hours.'}],{credits:1});
  const body=action=>JSON.stringify({action,options,requestId:crypto.randomUUID()});
  const r=await readStream(await privateResearch(body('research'),env,{search,call,stats}),()=>{});
  assert.equal(r.analysisStatus.state,'failed');
  assert.match(r.analysisStatus.reason,/invalid JSON/);
  assert.equal(r.stages.reduce((n,s)=>n+s.tavilyCredits,0),4);
  const forbidden=()=>assert.fail('offline replay contacted a provider');
  const saved=await readStream(await privateResearch(body('replay'),env,{search:forbidden,call:forbidden}),()=>{});
  assert.equal(saved.rows.grams.o1.value,170);
  assert.ok(saved.stages.every(s=>s.tavilyCredits===0));
  let calls=0;
  const retryCall=async (url,init)=>{assert.ok(url.startsWith('https://api.cloudflare.com/'));calls++;return Response.json({success:true,result:{response:aiFixture(JSON.parse(init.body)).response}});};
  const retry=await readStream(await privateResearch(body('retry-analysis'),env,{search:forbidden,call:retryCall}),()=>{});
  assert.equal(calls,2);
  assert.equal(retry.analysisStatus.state,'completed');
  assert.ok(retry.stages.every(s=>s.tavilyCredits===0));
});
