import test from 'node:test';
import assert from 'node:assert/strict';
import {validateOptions} from '../public/lib/domain.js';
import {searchPlan,legacySearchPlan,cacheCandidates,researchInterests} from '../public/lib/research-plan.js';
import {collect,sourceRank,alreadyCovered} from '../src/sources.js';
import {applyExtractResult,selectExtractTargets} from '../src/extraction.js';
import {evaluate,validateClaim} from '../public/lib/evidence.js';
import {defaultSettings} from '../public/lib/scoring.js';
import {insightCandidates} from '../public/lib/insights.js';
import {research} from '../src/research.js';
import {factDiagnostics,evidencePassages,stagedAnalysis} from '../src/staged-analysis.js';
import {aiFixture} from './ai-fixture.js';
const now='2026-12-10T06:00:00Z';
const dates={published_date:'2026-12-09',retrieved:now};
const opts=validateOptions([{name:'iPhone 15'},{name:'iPhone 16'}]);
const interests={...researchInterests('Everyday personal use; price-to-performance'),priorityKeys:['price','playback']};
const hit=(option,url,raw_content,title=option.name+' - Tech Specs')=>({url,title,raw_content,...dates});
const support=(o,i,weight)=>hit(o,'https://support.apple.com/en-us/mock-'+i,
  '# '+o.name+' - Tech Specs\n## Chip\n* Test '+i+' chip\n## Size and Weight\nWeight: '+weight+' grams');
test('exact names, technical support, price basis, benchmarks and owner jobs are bounded; legacy queries retained',()=>{
  const jobs=searchPlan(opts,'phone',interests);
  assert.equal(jobs.length,8);
  assert.ok(jobs.every(j=>j.query.startsWith('"'+j.option.name+'"')));
  assert.ok(jobs.filter(j=>j.stage==='specifications').every(j=>/support tech specs.*chip processor.*video playback/.test(j.query)));
  assert.ok(jobs.filter(j=>j.stage==='specifications').every(j=>j.domains.includes('support.apple.com')));
  assert.ok(jobs.filter(j=>j.stage==='price').every(j=>/unlocked buy price in stock US/.test(j.query)));
  assert.ok(jobs.filter(j=>j.stage==='review').every(j=>j.performance&&/Geekbench 6 CPU single core multi core benchmark/.test(j.query)));
  assert.equal(jobs.filter(j=>j.stage==='owner').length,2);
  assert.ok(legacySearchPlan(opts,'phone',interests).every(j=>cacheCandidates(opts,'phone',jobs).some(c=>c.query===j.query)));
  for(const [profile,names,rx] of [['housing',['Elm Apartment','Oak Apartment'],/floor plans.*lease/],['service',['Basic service plan','Premium service plan'],/monthly pricing contract terms/]]){
    const options=validateOptions(names.map(name=>({name})));
    const plan=searchPlan(options,profile,interests);
    assert.ok(plan.filter(j=>j.stage==='specifications').every(j=>rx.test(j.query)&&!/processor|storage/.test(j.query)));
    assert.ok(plan.filter(j=>j.stage==='price').every(j=>/location|region/.test(j.query)&&!/unlocked/.test(j.query)));
  }
});
test('support specifications outrank general pages; bogus redirect, related shopping and date metadata are rejected',()=>{
  const o=opts[0],sources=[],diagnostics=[];
  const official=support(o,1,171);
  const marketing=hit(o,'https://www.apple.com/phone','Weight: 180 grams',o.name+' overview');
  const redirect=hit(o,'https://www.apple.com/old',' # New Phones\n## Other Phone 18\nWeight: 222 grams');
  const wrong=hit(o,'https://www.apple.com/accessory','# iPhone 16e\nWeight: 200 grams');
  assert.ok(sourceRank(official,o)>sourceRank(marketing,o));
  collect([marketing,redirect,wrong,official],o,now,sources,opts,{diagnostics});
  assert.equal(diagnostics.length,2);
  const cell=evaluate(opts,'phone',sources,now).grams.o1;
  assert.equal(cell.value,171);
  assert.ok(cell.claims.every(c=>sources.find(s=>s.id===c.sourceId).url===official.url));
});
test('only missing-criterion evidence can make extracted pages useful; raw capture stays in cache',async()=>{
  const o=opts[0],url='https://www.apple.com/old-shop',sources=[],diagnostics=[],cache=new Map();
  const response={results:[{url,raw_content:'# Buy iPhone 15\n## FAQs\nShipping is available.\n## Which phone is right for you?\n| Field | iPhone 15 | iPhone 16 |\n|---|---|---|\n| Weight | 250 grams | 333 grams |'}]};
  const n=await applyExtractResult({response,targets:[{url,option:o,title:'Buy iPhone 15',missing:['grams','price']}],options:opts,sources,now,diagnostics,
    cache:async m=>cache.set(m.key,m.value)});
  assert.equal(n,0);assert.equal(sources.length,0);assert.equal(cache.size,1);
  assert.match(diagnostics[0].reason,/no evidence/i);
});
const retailer=(o,i,price,configuration='128 GB',condition='New',region='United States',available='In stock',published='2026-12-09')=>({
  url:'https://www.bestbuy.com/mock-'+i,title:o.name+' exact offer',
  raw_content:'# '+o.name+' exact offer\n## Pricing\nCurrent purchase price: USD '+price+'; Storage: '+configuration+'; Condition: '+condition+'; Market: '+region+'; Unlocked; '+available,
  ...(published?{published_date:published}:{})
});
test('fresh comparable retailer offers retain exact cited storage, condition, market and availability',()=>{
  const sources=[];
  for(const [i,o] of opts.entries())collect([retailer(o,i,500+i*100)],o,now,sources,opts);
  const rows=evaluate(opts,'phone',sources,now);
  assert.deepEqual(opts.map(o=>rows.price[o.id].value),[500,600]);
  assert.ok(opts.every(o=>rows.price[o.id].priceBasis==='US · new · 128 GB · unlocked · one-time purchase'));
  assert.ok(rows.price.o1.claims.every(c=>validateClaim(c,sources)));
  assert.equal(defaultSettings({options:opts,profile:'phone',rows}).comparable.price,true);
});
test('stale, unavailable, different-condition, configuration and non-US prices do not produce false matching offers',()=>{
  for(const args of [
    [500,'128 GB','New','Canada','In stock','2026-12-09'],
    [500,'128 GB','New','United States','Out of stock','2026-12-09'],
    [500,'128 GB','New','United States','In stock','2026-10-01'],
    [500,'128 GB','New','United States','In stock',null],
    [0,'128 GB','New','United States','In stock','2026-12-09']
  ]){
    const sources=[];collect([retailer(opts[0],1,...args)],opts[0],now,sources,opts);
    assert.equal(evaluate(opts,'phone',sources,now).price.o1.value,null);
  }
  for(const [configuration,condition] of [['256 GB','New'],['128 GB','Refurbished']]){
    const sources=[];
    collect([retailer(opts[0],1,500)],opts[0],now,sources,opts);
    collect([retailer(opts[1],2,600,configuration,condition)],opts[1],now,sources,opts);
    const rows=evaluate(opts,'phone',sources,now);
    assert.equal(defaultSettings({options:opts,profile:'phone',rows}).comparable.price,undefined);
  }
});
test('multiple current prices compare the same storage and condition before selecting the lowest retained offer',()=>{
  const sources=[];
  collect([retailer(opts[0],1,450,'256 GB'),retailer(opts[0],2,500),retailer(opts[0],3,480)],opts[0],now,sources,opts);
  collect([retailer(opts[1],4,550),retailer(opts[1],5,520,'256 GB','Refurbished')],opts[1],now,sources,opts);
  const rows=evaluate(opts,'phone',sources,now);
  assert.deepEqual(opts.map(o=>rows.price[o.id].value),[480,550]);
  assert.match(rows.price.o1.reason,/Lowest verified/);
  assert.equal(rows.price.o1.priceBasis,rows.price.o2.priceBasis);
  assert.ok(rows.price.o1.claims.every(c=>c.value===480&&validateClaim(c,sources)));
});
test('a directly extracted complete offer can use its exact observation date, never old search text',async()=>{
  const o=opts[0],source=retailer(o,1,500,'128 GB','New','United States','In stock',null);
  const sources=[];
  collect([{...source,raw_content:source.raw_content.replace('500','700')}],o,now,sources,opts);
  const n=await applyExtractResult({response:{results:[source]},targets:[{url:source.url,option:o,title:source.title,missing:['price']}],options:opts,sources,now});
  assert.equal(n,1);
  const cell=evaluate(opts,'phone',sources,now).price.o1;
  assert.equal(cell.value,500);
  assert.ok(cell.claims.every(c=>c.value===500));
  assert.equal(evaluate(opts,'phone',sources,'2026-12-20').price.o1.value,null);
});
test('processor names do not prove speed; matched benchmarks become top priority and unrelated reviews do not stop research',async()=>{
  const sources=[];
  for(const [i,o] of opts.entries())collect([support(o,i+1,170+i)],o,now,sources,opts);
  let r=await research({options:opts,profile:'phone',interests,retainedSources:sources,plan:[],search:()=>assert.fail('offline'),now});
  assert.ok(insightCandidates(r,interests).some(c=>c.id==='processor-identity'&&/No comparable/.test(c.limitation)));
  const review=searchPlan(opts,'phone',interests).find(j=>j.stage==='review');
  const off=hit(opts[0],'https://www.pcmag.com/reviews/mock-0','We measured 8 hours in Battery Loop Test v2 at 200 nits.',opts[0].name+' review');
  collect([off],opts[0],now,sources,opts);
  assert.equal(alreadyCovered(review,sources,'phone'),false);
  for(const [i,o] of opts.entries())collect([hit(o,'https://www.pcmag.com/reviews/score-'+i,
    'We measured '+(2000+i*500)+' points in Geekbench 6 single-core using default settings.',o.name+' independent review')],o,now,sources,opts);
  r=await research({options:opts,profile:'phone',interests,retainedSources:sources,plan:[],search:()=>assert.fail('offline'),now});
  assert.equal(r.pairedTests.length,1);
  assert.ok(insightCandidates(r,interests).some(c=>c.id==='processor-performance'&&c.priority>=10&&c.sourceIds.length===2));
});
test('zero placeholder and partial status: distinguish rejected facts from verified table coverage',async()=>{
  const sources=[];
  collect([support(opts[0],1,171)],opts[0],now,sources,opts);
  const scoped=evidencePassages(sources,opts,'phone',interests);
  const p=scoped.find(x=>x.criterion==='grams');
  const raw={facts:[{key:'grams',value:171,evidenceId:p.id},{key:'camera',value:0,evidenceId:p.id}],unknowns:['camera']};
  assert.equal(factDiagnostics(raw,opts[0],scoped,sources).filter(d=>d.accepted).length,1);
  const r=await stagedAnalysis(sources,opts,'phone',{run:async(_,req)=>req.max_tokens===900?{response:{facts:[{key:'grams',evidenceId:p.id}],unknowns:['camera']}}:aiFixture(req)},null,[],{now,interests});
  assert.equal(r.analysisStatus.state,'partial');
  assert.match(r.analysisStatus.reason,/no validated evidence/);
  assert.equal(r.analysisStatus.rejected,0);
  assert.equal(r.analysisStatus.quality.verified,1);
  assert.equal(r.rows.camera.o1.value,null);
});
