import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {privateResearch} from '../scripts/private-research.js';
import {PrivateUsage,privateCaps} from '../scripts/private-usage.js';
import {tavilyExtract,extractURL,maxExtractURLs} from '../src/providers.js';
import {eligibleExtractSources,selectExtractTargets,applyExtractResult} from '../src/extraction.js';
import {collect} from '../src/sources.js';
import {criteriaFor,validateOptions} from '../public/lib/domain.js';
import {validateClaim,evaluate} from '../public/lib/evidence.js';
import {readStream} from '../public/lib/local-report.js';
import {searchPlan} from '../public/lib/research-plan.js';
import {boundedResults,digest} from '../src/cache.js';
import {aiFixture} from './ai-fixture.js';

const now=new Date().toISOString();
const fixtureURL='https://www.apple.com/fixture-specifications';
const names=['iPhone 15','iPhone 16'];
const options=validateOptions(names.map(name=>({name})));
const table=(header,rows)=>[header,'|---|---|---|',...rows].join('\n');
const title='iPhone 15 and iPhone 16 Technical Specifications';
const short=table('| Criterion | iPhone 15 | iPhone 16 |',['| Weight | 171 grams | 170 grams |']);
const full=table('| Criterion | iPhone 15 | iPhone 16 |',[
  '| Weight | 171 grams | 170 grams |',
  '| Display size | 6.1 inches | 6.1 inches |',
  '| Video playback | Up to 20 hours | Up to 22 hours |',
  '| Video playback (streamed) | Up to 16 hours | Up to 18 hours |',
  '| Base storage | 128GB | 128GB |',
  '| Main rear camera | 48 MP | 48 MP |'
]);
const hit={url:fixtureURL,title,raw_content:short};
// Mock values/URLs are fixtures; there is no connection to either provider.
const free={account:{current_plan:'Researcher',plan_usage:12,plan_limit:1000,paygo_limit:null,paygo_usage:0},key:{limit:null}};
function config(t){
  const folder=mkdtempSync(path.join(os.tmpdir(),'df-extract-'));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  return {DECISIONFLOW_AI_ACCOUNT_SNAPSHOT:JSON.stringify({used:0,freePlan:true,exclusive:true,checkedAt:new Date().toISOString()}),DECISIONFLOW_FREE_ONLY:'1',TAVILY_API_KEY:'fixture',CLOUDFLARE_ACCOUNT_ID:'1'.repeat(32),
    CLOUDFLARE_AI_TOKEN:'fixture',DECISIONFLOW_USAGE_DB:path.join(folder,'usage.sqlite')};
}
const body=(action='research',opts=options,profile='phone',interests={})=>JSON.stringify({action,requestId:crypto.randomUUID(),options:opts,profile,interests});
const forbidden=()=>assert.fail('Unexpected external request');
function mockCalls(onExtract,events=[],allowance=free,readiness=true){
  return async(url,init)=>{
    if(url==='https://api.tavily.com/usage'){events.push('allowance');return Response.json(allowance);}
    if(url==='https://api.tavily.com/extract'){events.push('extract');return onExtract(JSON.parse(init.body));}
    assert.match(url,/^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/[a-f0-9]{32}\/ai\/run\//);
    const input=JSON.parse(init.body);
    events.push(input.max_tokens===80?'readiness':'ai');
    return Response.json({success:true,result:input.max_tokens===80&&!readiness?{response:'bad'}:aiFixture(input)});
  };
}

test('Extract uses the fixed endpoint, basic full Markdown and only requested safe URLs',async()=>{
  const two='https://www.apple.com/fixture-other';
  const result=await tavilyExtract([fixtureURL,two],{TAVILY_API_KEY:'fixture'},async(url,init)=>{
    assert.equal(url,'https://api.tavily.com/extract');assert.equal(init.method,'POST');assert.equal(init.redirect,'error');
    assert.equal(init.headers.Authorization,'Bearer fixture');
    const p=JSON.parse(init.body);
    assert.deepEqual(p.urls,[fixtureURL,two]);
    assert.equal(p.extract_depth,'basic');assert.equal(p.format,'markdown');
    assert.equal(p.include_usage,true);assert.equal(p.include_images,false);
    assert.ok(!('query'in p)&&!('chunks_per_source'in p));
    return Response.json({results:[{url:fixtureURL,raw_content:full},{url:'https://other.com/forged',raw_content:'malicious'},
      {url:fixtureURL,raw_content:'duplicate'}],failed_results:[{url:two,error:'provider private text'}],usage:{credits:0}});
  });
  assert.equal(result.results.length,1);assert.equal(result.results[0].raw_content,full);
  assert.deepEqual(result.failed,[two]);assert.equal(result.credits,0);assert.equal(result.confirmedNoCharge,false);
  for(const bad of ['http://www.apple.com/specs','https://127.0.0.1/', 'https://user:pass@example.com/specs',
    'https://www.apple.com/specs?token=bad','https://www.apple.com/account/profile']){
    assert.equal(extractURL(bad),'');await assert.rejects(tavilyExtract([bad],{},forbidden),/Invalid extraction targets/);
  }
  await assert.rejects(tavilyExtract(Array.from({length:maxExtractURLs+1},(_,i)=>fixtureURL+i),{},forbidden),/Invalid extraction targets/);
  await assert.rejects(tavilyExtract([fixtureURL,fixtureURL],{},forbidden),/Invalid extraction targets/);
  await assert.rejects(tavilyExtract([fixtureURL],{},async()=>Response.json({results:[],failed_results:[],usage:{credits:2}})),/unexpected credit usage/);
});

test('selection ranks missing supported criteria, avoids irrelevant pages and deduplicates one URL per option',()=>{
  const sources=[];for(const opt of options)collect([hit],opt,now,sources,options);
  const hits=[{retrieved:now,results:[hit,hit,
    {url:'https://www.apple.com/fixture-repair',title:'iPhone 15 repair price',raw_content:'Repair fee: USD 99'},
    {url:'https://reddit.com/r/iphone',title:'iPhone 15 specifications',raw_content:'Weight'},
    {url:'https://www.apple.com/fixture-secret?key=bad',title:'iPhone 15 specifications'},
    {url:'https://support.apple.com/iphone-16-pro',title:'iPhone 16 Pro specifications'},
    {url:'https://unverified.example.com/iphone-15',title:'iPhone 15 specifications'}
  ]}];
  const eligible=eligibleExtractSources(hits,options);
  assert.equal(eligible.length,2);
  const selected=selectExtractTargets({options,profile:'phone',sources,hits,now,interests:{priorityKeys:['playback']}});
  assert.equal(selected.length,2);assert.equal(new Set(selected.map(x=>x.url)).size,1);
  assert.ok(selected.every(x=>x.prioritized&&x.missing.includes('playback')&&!x.missing.includes('grams')&&!x.missing.includes('price')));
  const complete=[];for(const o of options)collect([{...hit,raw_content:full}],o,now,complete,options);
  assert.deepEqual(selectExtractTargets({options,profile:'phone',sources:complete,hits,now}),[]);
});

test('private mocked end to end: two searches and one bounded extract replace broad followups, cache and replay',async t=>{
  const env=config(t),events=[],stats={searches:0};
  const call=mockCalls(p=>{assert.deepEqual(p.urls,[fixtureURL]);return Response.json({
    results:[{url:fixtureURL,raw_content:full}],failed_results:[],usage:{credits:0}});},events);
  const search=async()=>{events.push('search');return Object.assign([hit],{credits:1});};
  const extract=(urls,env)=>tavilyExtract(urls,env,call);
  const report=await readStream(await privateResearch(body(),env,{call,search,extract,stats}),()=>{});
  assert.equal(stats.searches,2);assert.equal(stats.extractions,1);
  assert.ok(events.indexOf('readiness')<events.indexOf('search'));
  assert.ok(events.lastIndexOf('search')<events.indexOf('extract'));
  assert.equal(report.rows.playback.o1.value,20);assert.equal(report.rows.playback.o2.value,22);
  assert.equal(report.rows.camera.o2.value,48);assert.equal(report.rows.price.o1.value,null);
  assert.equal(Object.values(report.rows).flatMap(row=>Object.values(row)).filter(c=>c.value!==null).length,12);
  for(const row of Object.values(report.rows))for(const c of Object.values(row))for(const claim of c.claims)assert.ok(validateClaim(claim,report.sources));
  const stage=report.stages.find(x=>x.stage==='Tavily Extract');
  assert.equal(stage.urlCount,1);assert.equal(stage.succeeded,1);assert.equal(stage.tavilyCredits,0);assert.equal(stage.reservedCredits,1);
  assert.equal(report.allowance.day.remaining,privateCaps.day-3);
  const ledger=new PrivateUsage(env.DECISIONFLOW_USAGE_DB);
  const captured=ledger.cache({op:'get',key:await digest(['extract-basic-markdown-v1',fixtureURL])}).value;
  assert.equal(captured.raw_content,full);
  assert.ok(report.sources.every(s=>s.extractedAt));
  const saved=await readStream(await privateResearch(body('replay'),env,{call:forbidden,search:forbidden,extract:forbidden}),()=>{});
  assert.equal(saved.rows.playback.o1.value,20);
  assert.ok(saved.stages.every(s=>s.tavilyCredits===0));
  assert.equal(ledger.change().allowance.day.remaining,privateCaps.day-3);
  // A later explicitly requested study may check allowance, but the already
  // cached fuller evidence means neither Search nor Extract needs another call.
  const second=await readStream(await privateResearch(body(),env,{call,search:forbidden,extract:forbidden}),()=>{});
  assert.equal(second.rows.playback.o2.value,22);
  assert.equal(second.allowance.day.remaining,privateCaps.day-3);
  const previousOnly=await readStream(await privateResearch(body(),env,{call:forbidden,search:forbidden,extract:forbidden}),()=>{});
  assert.equal(previousOnly.rows.streamed.o2.value,18);
  assert.equal(previousOnly.allowance.day.remaining,privateCaps.day-3);

});

test('all confirmed failed URLs refund the reserved credit; no repeat extraction',async t=>{
  const env=config(t),stats={searches:0};
  const call=mockCalls(p=>Response.json({results:[],failed_results:p.urls.map(url=>({url})),usage:{credits:0}}));
  const search=async()=>Object.assign([hit],{credits:1});
  const report=await readStream(await privateResearch(body(),env,{call,search,extract:(u,e)=>tavilyExtract(u,e,call),stats}),()=>{});
  const stage=report.stages.find(s=>s.stage==='Tavily Extract');
  assert.equal(stats.extractions,1);assert.equal(stage.reservedCredits,0);assert.equal(stage.tavilyCredits,0);
  assert.ok(stats.searches+stats.extractions<=searchPlan(options,'phone').length);
  assert.equal(report.allowance.day.remaining,privateCaps.day-stats.searches);
  assert.equal(report.rows.grams.o1.value,171);assert.match(report.warnings.join(' '),/no automatic retry/);
});

test('a timeout retains the one-credit safety reservation and stops further Tavily requests',async t=>{
  const env=config(t),stats={searches:0};
  const call=mockCalls(()=>{throw Error('uncertain timeout');});
  const report=await readStream(await privateResearch(body(),env,{call,search:async()=>Object.assign([hit],{credits:1}),
    extract:(u,e)=>tavilyExtract(u,e,call),stats}),()=>{});
  const stage=report.stages.find(s=>s.stage==='Tavily Extract');
  assert.equal(stats.extractions,1);assert.equal(stats.searches,2);assert.equal(stage.reservedCredits,1);assert.equal(stage.tavilyCredits,null);
  assert.equal(report.allowance.day.remaining,privateCaps.day-3);
  assert.equal(report.rows.grams.o1.value,171);
});

test('an extraction-only run from cached searches still checks allowance and readiness',async t=>{
  const env=config(t),ledger=new PrivateUsage(env.DECISIONFLOW_USAGE_DB);
  const lookup=searchPlan(options,'phone');
  for(const job of lookup)ledger.cache({op:'put',key:await digest(['basic-full-v2',job.query.toLowerCase(),job.domains]),
    value:{results:boundedResults([hit]),retrieved:now}});
  const events=[];
  const denied=mockCalls(forbidden,events,{...free,account:{...free.account,plan_usage:1000}});
  const stats={searches:0};
  const report=await readStream(await privateResearch(body(),env,{call:denied,search:forbidden,extract:forbidden,stats}),()=>{});
  assert.equal(stats.extractions,undefined);assert.match(report.warnings.join(' '),/allowance/);
  assert.ok(!events.includes('readiness'));assert.equal(ledger.change().allowance.day.remaining,privateCaps.day);
  const badReady=mockCalls(forbidden,events,free,false);
  await assert.rejects(async()=>readStream(await privateResearch(body(),env,{call:badReady,search:forbidden,extract:forbidden}),()=>{}),/readiness check failed/);
  assert.equal(ledger.change().allowance.day.remaining,privateCaps.day);
});

test('selective scoped extraction works for housing and services, not just products',async()=>{
  for(const [profile,names,key,values,label,unit] of [
    ['housing',['Elm Apartment','Oak Apartment'],'area',[700,950],'Floor area','sq ft'],
    ['service',['Basic plan','Premium plan'],'term',[12,6],'Contract term','months']
  ]){
    const opts=validateOptions(names.map(name=>({name,url:'https://provider.example.com/details'})));
    const url=opts[0].url,title=names.join(' and ')+' specifications';
    const first={title,url,raw_content:profile==='housing'?'Floor plan specifications':'Plan terms'};
    const hits=[{results:[first],retrieved:now}];
    const sources=[];for(const o of opts)collect([first],o,now,sources,opts);
    const targets=selectExtractTargets({options:opts,profile,sources,hits,now,interests:{priorityKeys:[key]}});
    assert.equal(targets.length,2);assert.ok(targets.every(x=>x.missing.includes(key)));
    const raw=table('| Metric | '+names.join(' | ')+' |',['| '+label+' | '+values[0]+' '+unit+' | '+values[1]+' '+unit+' |']);
    await applyExtractResult({response:{results:[{url,raw_content:raw}]},targets,options:opts,sources,now});
    const rows=evaluate(opts,profile,sources,now);
    assert.deepEqual(opts.map(o=>rows[key][o.id].value),values);
    assert.ok(!Object.hasOwn(rows,'camera'));
    assert.ok(rows[key].o1.claims.every(c=>validateClaim(c,sources)));
  }
});

test('full priority plan shares the eight-credit ceiling and retains pricing, review and owner searches', async t=>{
  const env=config(t),stats={searches:0},stages=[];
  const interests={price:true,review:true,owner:true,priorityKeys:['playback']};
  const call=mockCalls(p=>Response.json({results:[{url:fixtureURL,raw_content:full}],failed_results:[],usage:{credits:1}}));
  const report=await readStream(await privateResearch(body('research',options,'phone',interests),env,{
    call,search:async job=>{stages.push(job.stage);return Object.assign([hit],{credits:1});},
    extract:(u,e)=>tavilyExtract(u,e,call),stats}),()=>{});
  assert.equal(searchPlan(options,'phone',interests).length,8);
  assert.equal(stats.extractions||0,0);assert.equal(stats.searches,8);
  assert.deepEqual(stages.filter(x=>x==='price'),['price','price']);
  assert.equal(stages.filter(x=>x==='owner').length,2);assert.equal(stages.filter(x=>x==='review').length,2);
  assert.equal(report.stages.reduce((sum,s)=>sum+(s.tavilyCredits||0),0),8);
  assert.equal(report.allowance.day.remaining,privateCaps.day-8);
  assert.equal(report.rows.playback.o1.value,null);
});

test('complete specifications and nonmatching prices do not trigger extract',async t=>{
  const env=config(t),stats={searches:0};
  const call=mockCalls(forbidden);
  const report=await readStream(await privateResearch(body(),env,{
    call,search:async()=>Object.assign([{...hit,raw_content:full}],{credits:1}),
    extract:forbidden,stats}),()=>{});
  assert.equal(stats.extractions,undefined);
  assert.equal(stats.searches,2);
  assert.equal(report.allowance.day.remaining,privateCaps.day-2);
  assert.equal(report.rows.price.o1.value,null);
});
