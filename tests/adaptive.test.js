import test from 'node:test';
import assert from 'node:assert/strict';
import { profileFor, profileForContext, validateOptions, resolveProfile } from '../public/lib/domain.js';
import { evaluate, validateClaim } from '../public/lib/evidence.js';
import { suggestedCriteria, addPriority, removePriority, practicalGap, mixedDecision, priorityKeys } from '../public/lib/criteria.js';
import { score, valueFor, defaultSettings, restoreSettings, costEstimate, performanceCriterion } from '../public/lib/scoring.js';
import { checkedBenchmarkGroups } from '../src/benchmarks.js';
import { validReport } from '../public/lib/storage.js';

const date='2026-12-10T20:00:00.000Z';
function report(names,context,notes,profile=profileFor(names),category='Official'){
  const options=validateOptions(names.map(name=>({name})));
  const sources=options.map((o,i)=>({id:'s'+(i+1),optionId:o.id,category,title:o.name,
    excerpt:notes[i]||'',url:'https://example.com/'+o.id,retrieved:date,published:date.slice(0,10)}));
  return {id:'mock-'+profile,version:1,title:names.join(' vs '),mode:'documents',context,profile,options,sources,date,
    rows:evaluate(options,profile,sources,date),warnings:['Fictional test evidence, not real product facts.'],highStakes:false};
}
const phones=()=>report(['Pixel 9','Galaxy S24'],'Everyday use; battery life and value for money',[
  'Current purchase price: USD 600; Video playback: Up to 20 hours; Video playback (streamed): Up to 16 hours; Weight: 171 g; Base internal storage: 128 GB',
  'Current purchase price: USD 500; Video playback: Up to 25 hours; Video playback (streamed): Up to 20 hours; Weight: 170 g; Base internal storage: 128 GB'
]);
const laptops=()=>report(['ThinkPad T14 laptop','Dell XPS 13 laptop'],'Programming, portability, storage and battery',[
  'Weight: 1.2 kg; Base memory: 16 GB; Standard SSD: 256 GB; Display size: 14 in',
  'Weight: 1.21 kg; Base memory: 32 GB; Standard SSD: 512 GB; Display size: 13 in'
]);
const apartments=()=>report(['Elm Apartment','Oak Apartment'],'Budget-friendly with room to work and a short commute',[
  'Monthly rent: USD 800; Floor area: 400 sq ft; One-way commute: 10 min; Security deposit: USD 800; Lease term: 12 months',
  'Monthly rent: USD 1200; Floor area: 800 sq ft; One-way commute: 11 min; Security deposit: USD 1200; Lease term: 12 months'
]);
const subscriptions=()=>report(['Basic subscription','Plus subscription'],'Value for money, no contract and access to content',[
  'Monthly cost: USD 10; Upfront cost: USD 200; Contract term: 0 months',
  'Monthly cost: USD 30; Upfront cost: USD 0; Contract term: 12 months'
]);
const travel=()=>report(['Buy a car','Use Uber'],'Daily commute, lower cost and convenience',[
  'One-way commute: 18 min','One-way commute: 21 min'
]);
const only=(r,weights)=>({...defaultSettings(r),weights});
test('selects different local priorities for all five decision types; keeps non-comparable technical metrics out',()=>{
  const a=phones(),b=laptops(),c=apartments(),d=subscriptions(),e=travel();
  assert.deepEqual([a,b,c,d,e].map(r=>r.profile),['phone','laptop','housing','service','transport']);
  assert.equal(suggestedCriteria(a).weights.playback,5);
  assert.ok(!Object.hasOwn(suggestedCriteria(a).weights,'ssd'));
  assert.equal(suggestedCriteria(b).weights.ssd,5);
  assert.equal(suggestedCriteria(b).weights.performance,5);
  assert.equal(suggestedCriteria(c).weights.area,5);
  assert.equal(suggestedCriteria(c).weights.commute,5);
  assert.equal(suggestedCriteria(d).weights.term,5);
  assert.ok(Object.values(suggestedCriteria(d).customPriorities).some(p=>/content/.test(p.label)));
  assert.equal(suggestedCriteria(e).weights.total,5);
  assert.equal(suggestedCriteria(e).weights.monthly,0);
  assert.equal(profileForContext(['Basic','Plus'],'Monthly subscription'), 'service');
  assert.equal(profileFor(['Phone plan A','Phone plan B']),'service');
  assert.equal(resolveProfile(['ThinkPad laptop','Streaming subscription'],'laptop'),'general');
  assert.ok(priorityKeys(b).includes('ssd'));
  for(const r of [a,b,c,d,e]){
    assert.ok(validReport(r));
    assert.ok(Object.values(r.rows).flatMap(Object.values).flatMap(c=>c.claims).every(c=>validateClaim(c,r.sources)));
  }
});
test('battery receives one capped group weight, not separate votes for correlated measurements',()=>{
  const r=phones(),s=only(r,{price:3,playback:5,streamed:5});
  s.comparable.price=true;
  const withBoth=score(r,s);
  assert.equal(withBoth.groups.find(g=>g.id==='battery').weight,5);
  const before=withBoth.ranked.map(o=>o.score);
  s.weights.streamed=0;
  const after=score(r,s).ranked.map(o=>o.score);
  assert.deepEqual(before,after);
});
test('minor physical differences become ties but meaningful differences stay visible',()=>{
  const r=laptops(),s=only(r,{weight:5});
  assert.equal(practicalGap('weight',1.2,1.21),false);
  assert.equal(practicalGap('commute',10,11),false);
  assert.equal(practicalGap('commute',10,20),true);
  const result=score(r,s);
  assert.equal(result.title,'A close call');
  assert.deepEqual(result.ranked.map(o=>o.score),[100,100]);
  assert.equal(result.ranked[1].parts[0].measurements[0].withinThreshold,true);
  s.weights.ram=5;
  assert.equal(score(r,s).title,r.options[1].name);
});
test('user can reverse a housing preference; strict requirements and unknowns override scores',()=>{
  const r=apartments(),s=only(r,{rent:5,area:1});
  s.comparable.rent=true;
  assert.equal(score(r,s).title,r.options[0].name);
  s.weights={rent:1,area:5};
  assert.equal(score(r,s).title,r.options[1].name);
  s.weights.area=0;
  s.limits.area={operator:'min',value:600};
  assert.equal(score(r,s).title,r.options[1].name);
  assert.equal(score(r,s).ranked.find(x=>x.id==='o1').state,'Requirement unmet');
  r.rows.area.o2.value=null;
  assert.equal(score(r,s).title,'Check your requirements');
  assert.ok(score(r,s).ranked.every(x=>x.score===null));
});
test('important evidence missing, low coverage, and possible reversal cannot produce a definitive rank',()=>{
  const r=apartments(),s=only(r,{area:5,commute:4});
  assert.ok(score(r,s).criticalMissing.includes('commute'));
  assert.equal(score(r,s).definitive,false);
  s.weights={area:5,commute:1};
  // A 50% area gap is large enough to remain first despite low-priority unknown.
  assert.equal(score(r,s).title,r.options[1].name);
  r.rows.area.o1.value=740;
  const blocked=score(r,s);
  assert.equal(blocked.definitive,false);
  assert.equal(blocked.title,'More evidence needed');
  assert.equal(blocked.ranked[0].id,'o1');
  assert.ok(blocked.ranked.every(x=>x.score===null));
});
test('matched performance counts locally; a mismatched test or third-party run cannot create a ranking',()=>{
  const r=laptops(),s=only(r,{performance:5});
  const benchmarkSources=r.options.map((o,i)=>({id:'s'+(i+3),optionId:o.id,model:o.name,title:o.name,
    url:'https://review.example.com/'+o.id,category:'Independent review',
    excerpt:'Geekbench 6.3 single-core score: '+[1000,1700][i]+' points\nMethod: same test mode',
    scopeSections:[{heading:'',anchor:'',text:'Geekbench 6.3 single-core score: '+[1000,1700][i]+' points\nMethod: same test mode'}]}));
  r.sources.push(...benchmarkSources);
  r.pairedTests=checkedBenchmarkGroups(benchmarkSources);
  r.insightInterests={performanceFocus:'daily'};
  assert.equal(performanceCriterion(r).group.length,2);
  assert.equal(score(r,s).title,r.options[1].name);
  r.pairedTests[0][1].method='different';
  assert.equal(performanceCriterion(r),null);
  assert.ok(score(r,s).ranked.every(x=>x.score===null));
});
test('subscription horizon changes winner without double counting price; missing cost needs an explicit assumption',()=>{
  const r=subscriptions(),s=only(r,{monthly:5,upfront:5,total:5});
  s.compareTotals=true;s.months=2;
  assert.equal(score(r,s).title,r.options[1].name);
  assert.deepEqual(score(r,s).groups.find(g=>g.id==='cost').keys,['total']);
  s.months=24;
  assert.equal(score(r,s).title,r.options[0].name);
  r.rows.upfront.o2.value=null;
  assert.equal(valueFor(r,s,'total','o2'),null);
  assert.equal(score(r,s).definitive,false);
  s.scenarioUpfront.o2=0;
  assert.equal(valueFor(r,s,'total','o2'),720);
});
test('buying a car vs Uber requires comparable use and all cost inputs; break-even changes locally',()=>{
  const r=travel(),s=only(r,{total:5});
  assert.equal(mixedDecision(r).combinedCosts,true);
  s.compareTotals=true;
  assert.equal(costEstimate(r,s,'o2'),null);
  s.scenarioUpfront={o1:4000,o2:0};
  s.scenarioMonthly={o1:100,o2:0};
  s.scenarioPerTrip={o1:0,o2:10};
  assert.equal(costEstimate(r,s,'o2'),null);
  s.tripsPerMonth=30;
  assert.equal(costEstimate(r,s,'o1').total,5200);
  assert.equal(costEstimate(r,s,'o2').total,3600);
  assert.equal(score(r,s).title,r.options[1].name);
  s.months=36;
  assert.equal(costEstimate(r,s,'o1').total,7600);
  assert.equal(costEstimate(r,s,'o2').total,10800);
  assert.equal(score(r,s).title,r.options[0].name);
  s.budget=7000;
  assert.equal(score(r,s).title,'No option meets your limits');
  s.compareTotals=false;
  assert.equal(score(r,s).title,'Check your requirements');
});
test('mixed device/service options use shared outcomes, not incompatible specs',()=>{
  const r=report(['ThinkPad laptop','Remote workstation subscription'],'Cost, compatibility and convenience',['','']);
  assert.equal(r.profile,'general');
  assert.ok(!Object.hasOwn(r.rows,'ram'));
  const s=defaultSettings(r);
  assert.equal(s.weights.total,5);
  assert.equal(s.weights.personal,0);
  assert.ok(Object.values(s.customPriorities).some(p=>/Compatibility/.test(p.label)));
  assert.ok(score(r,s).ranked.every(x=>x.score===null));
});
test('custom priority add, remove, group, source scope and assumption labels survive save/restore',()=>{
  const r=apartments(),s=only(r,{});
  const id=addPriority(s,'Quiet study environment','comfort');
  assert.ok(id);assert.equal(addPriority(s,'quiet study environment'),null);
  s.weights[id]=5;
  s.customPriorities[id].ratings={o1:{value:5,sourceId:'s1'},o2:{value:2,sourceId:'s1'}};
  assert.equal(score(r,s).definitive,false);
  s.customPriorities[id].ratings.o2.sourceId='assumption';
  assert.equal(score(r,s).title,r.options[0].name);
  assert.equal(score(r,s).assumed,true);
  const restored=restoreSettings(r,JSON.parse(JSON.stringify(s)));
  assert.equal(score(r,restored).title,r.options[0].name);
  const second=addPriority(restored,'Noise at night','comfort');
  assert.ok(second);
  assert.equal(score(r,restored).groups.find(g=>g.id==='comfort').weight,5);
  assert.ok(removePriority(restored,id));
  assert.ok(!Object.hasOwn(restored.weights,id));
});
test('incompatible purchase conditions cannot be scored with a manual checkbox; old settings preserve missing performance gate',()=>{
  const r=phones(),s=only(r,{price:5});
  r.rows.price.o1.priceBasis='new;128 GB';
  r.rows.price.o2.priceBasis='used;128 GB';
  s.comparable.price=true;
  assert.equal(score(r,s).definitive,false);
  s.assumedPrices={o1:300,o2:600};
  assert.equal(score(r,s).title,r.options[0].name);
  r.context='Price-to-performance';
  const restored=restoreSettings(r,{weights:{price:5}});
  assert.equal(restored.weights.performance,5);
  assert.equal(score(r,restored).definitive,false);
});
test('time-based work benchmarks prefer shorter completion, battery tests prefer longer runtime',()=>{
  const r=laptops(),s=only(r,{performance:5});
  function measured(test,focus,unit){
    const method=focus==='battery'?'150 nits Wi-Fi browsing loop, balanced mode':'same test setup';
    const benchmarkSources=r.options.map((o,i)=>({id:'s'+(i+3),optionId:o.id,model:o.name,title:o.name,
      url:'https://review.example.com/'+o.id,category:'Independent review',
      excerpt:test+': '+[2,4][i]+' '+unit+'\nMethod: '+method,
      scopeSections:[{heading:'',anchor:'',text:test+': '+[2,4][i]+' '+unit+'\nMethod: '+method}]}));
    r.sources.splice(2,Infinity,...benchmarkSources);
    r.pairedTests=checkedBenchmarkGroups(benchmarkSources);
    r.insightInterests={performanceFocus:focus};
  }
  measured('Rendering benchmark v2','creative','hours');
  assert.equal(performanceCriterion(r)?.direction,-1);
  assert.equal(score(r,s).title,r.options[0].name);
  measured('Battery rundown test v2','battery','hours');
  assert.equal(performanceCriterion(r)?.direction,1);
  assert.equal(score(r,s).title,r.options[1].name);
});
test('mixed-option search planning targets common costs without sharing personal amounts or expanding the cap',async()=>{
  const {searchPlan,researchInterests,cacheCandidates}=await import('../public/lib/research-plan.js');
  const r=travel(),interests={...researchInterests('Daily commute, lower cost and convenience'),priorityKeys:['monthly','trip','commute']};
  const jobs=searchPlan(r.options,r.profile,interests);
  assert.ok(jobs.length<=8);
  assert.equal(new Set(jobs.map(j=>j.query)).size,jobs.length);
  assert.match(jobs.find(j=>j.stage==='specifications'&&j.option.id==='o1').query,/ownership recurring operating costs/);
  assert.match(jobs.find(j=>j.stage==='specifications'&&j.option.id==='o2').query,/per trip recurring fees/);
  assert.ok(jobs.every(j=>!j.query.includes('Daily commute, lower cost and convenience')));
  assert.ok(cacheCandidates(r.options,r.profile,jobs).some(j=>j.query.includes('official fares travel time recurring charges')));
});

test('live rent on different terms cannot decide a strict budget or show a rent advantage',async()=>{
  const {insightCandidates}=await import('../public/lib/insights.js');
  const r={...apartments(),mode:'live'},s=only(r,{rent:5});
  s.budget=950;
  assert.ok(score(r,s).ranked.every(o=>o.state==='Budget unknown'));
  assert.match(insightCandidates(r).find(item=>item.id==='rent').limitation,/same room type/);
  s.comparable.rent=true;
  assert.equal(score(r,s).ranked.find(o=>o.id==='o2').state,'Over budget');
  assert.match(insightCandidates(r,{},s).find(item=>item.id==='rent').text,/difference 400/);
});
