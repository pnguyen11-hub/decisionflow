import test from 'node:test';
import assert from 'node:assert/strict';
import {searchPlan,researchInterests,discoverySearchPlan,cacheCandidates} from '../public/lib/research-plan.js';
import {validateOptions} from '../public/lib/domain.js';
import {collect,alreadyCovered} from '../src/sources.js';
import {evaluate,validateClaim} from '../public/lib/evidence.js';
import {defaultSettings,score,valueFor} from '../public/lib/scoring.js';
import {practicalValue} from '../public/lib/preferences.js';
import {insightCandidates} from '../public/lib/insights.js';
import {benchmarkCandidates,checkedBenchmarkGroups} from '../src/benchmarks.js';
import {evidencePassages,extractionRequest,decodeStage,validatedFacts,stagedAnalysis} from '../src/staged-analysis.js';
import {attachDetails} from '../public/lib/local-report.js';
const now='2026-12-10T10:00:00Z';
const options=validateOptions([{name:'iPhone 15'},{name:'iPhone 16'}]);
const interests={price:true,review:true,purchaseCondition:'any',performanceFocus:'daily',priorityKeys:['price','playback']};
function offer(o,id,price,condition='New',storage='128GB',extra=''){
  return {title:o.name+' exact offer',url:'https://www.bestbuy.com/site/'+id,
    published_date:'2026-12-09',raw_content:'# '+o.name+' exact offer\nCurrent price is USDNow $'+price+'\nYou save $50\nwas $999\nStorage: '+storage+'\nCondition: '+condition+'\nMarket: United States\nUnlocked\nIn stock\n'+extra};
}
function sourcesFor(items,opts=options){
  const sources=[];
  for(const [o,item] of items)collect([item],o,now,sources,opts);
  return sources;
}
test('short retailer queries are condition-aware, bounded, storefront-only and preserve official queries and old cache keys',()=>{
  for(const condition of ['any','new','used','refurbished']){
    const plan=searchPlan(options,'phone',{...interests,purchaseCondition:condition});
    assert.equal(plan.length,8);
    for(const j of plan.filter(j=>j.stage==='price'||j.stage==='price followup')){
      assert.ok(j.query.startsWith('"'+j.option.name+'"'));
      assert.ok(j.query.length<100);
      assert.ok(!j.domains.includes('amazon.com'));
      assert.equal(/\bnew\b/i.test(j.query),condition==='new');
      if(condition==='used')assert.match(j.query,/pre-owned|used/);
      if(condition==='refurbished')assert.match(j.query,/refurbished/);
    }
    assert.deepEqual(plan.filter(j=>j.stage==='specifications').map(j=>j.query.replace(/ United States en-US$/,'')),discoverySearchPlan(options,'phone',interests).filter(j=>j.stage==='specifications').map(j=>j.query));
    assert.ok(discoverySearchPlan(options,'phone',interests).every(j=>cacheCandidates(options,'phone',plan).some(c=>c.query===j.query)));
  }
});
test('no selected condition chooses a labeled same-basis pair, not new by default; explicit preference filters offers',()=>{
  const sources=sourcesFor([
    [options[0],offer(options[0],1,500)],[options[1],offer(options[1],2,550)],
    [options[0],offer(options[0],3,300,'Refurbished: excellent')],[options[1],offer(options[1],4,400,'Refurbished: excellent')],
    [options[0],offer(options[0],5,250,'Used: good')],[options[1],offer(options[1],6,290,'Used: fair')]
  ]);
  for(const [condition,values] of [['any',[300,400]],['new',[500,550]],['refurbished',[300,400]],['used',[250,290]]]){
    const rows=evaluate(options,'phone',sources,now,[],{purchaseCondition:condition});
    assert.deepEqual(options.map(o=>rows.price[o.id].value),values,condition);
    assert.ok(Object.values(rows.price).flatMap(c=>c.claims).every(c=>validateClaim(c,sources)));
    assert.equal(defaultSettings({profile:'phone',options,rows}).comparable.price??false,condition!=='used');
    if(condition==='used')assert.ok(!insightCandidates({options,rows,sources},interests).some(c=>c.id==='price'));
  }
  const report={options,profile:'phone',sources,rows:{},date:now,mode:'live',facts:[],insightInterests:interests};
  const attached=attachDetails(report,{options:[],context:'',requirements:'',purchaseCondition:'new'});
  assert.equal(attached.rows.price.o1.value,500);
  assert.equal(attached.insightInterests.purchaseCondition,'new');
});
test('actual offer layout labels current price separately from old price; reject wrong terms, other models, market, stock and stale date',()=>{
  const o=options[0],good=offer(o,1,450,'New');
  const items=[
    {...good,raw_content:good.raw_content.replace('In stock','Out of stock')},
    {...good,raw_content:good.raw_content.replace('Market: United States','Contact us')},
    {...good,raw_content:good.raw_content+'\nTrade-in required'},
    {...good,raw_content:good.raw_content+'\nMonthly installment'},
    {...good,raw_content:good.raw_content+'\nMembership required'},
    {...good,raw_content:good.raw_content+'\nCurrent price $600'},
    {...good,raw_content:good.raw_content.replaceAll('iPhone 15','iPhone 15 Pro')},
    {...good,published_date:'2026-11-01'}
  ];
  assert.equal(evaluate(options,'phone',sourcesFor([[o,good]]),now).price.o1.value,450);
  for(const item of items)assert.equal(evaluate(options,'phone',sourcesFor([[o,item]]),now).price.o1.value,null,item.raw_content.slice(-90));
});
test('like-new is not new; unknown used grades do not qualify for automatic comparable prices',()=>{
  let sources=sourcesFor(options.map((o,i)=>[o,offer(o,i,300+i*50,'Pre-owned: Like new')]));
  let rows=evaluate(options,'phone',sources,now,[],{purchaseCondition:'new'});
  assert.deepEqual(options.map(o=>rows.price[o.id].value),[null,null]);
  rows=evaluate(options,'phone',sources,now,[],{purchaseCondition:'used'});
  assert.ok(rows.price.o1.priceBasis.includes('used'));
  assert.ok(rows.price.o1.priceBasis.includes('like new'));
  sources=sourcesFor(options.map((o,i)=>[o,offer(o,i,300+i*50,'Used')]));
  rows=evaluate(options,'phone',sources,now);
  assert.equal(rows.price.o1.status,'Limited');
  assert.equal(defaultSettings({profile:'phone',options,rows}).comparable.price,undefined);
});
test('an unlocked device with a required service, activation or new line is not a standalone offer',()=>{
  const o=options[0];
  const amount=terms=>evaluate(options,'phone',sourcesFor([[o,offer(o,1,450,'New','128GB',terms)]]),
    now,[],{purchaseCondition:'new'}).price[o.id].value;
  for(const terms of ['Activation required','Requires activation','Requires a carrier contract',
    'A new line is required','Carrier plan required','Activate today','Requires a data plan','With bill credits']){
    assert.equal(amount(terms),null,terms);
  }
  assert.equal(amount('No activation required'),450);
  assert.equal(amount('No carrier contract required'),450);
  assert.equal(amount('No trade-in required'),450);
  assert.equal(amount('No trade-in required. Activation required.'),null);
  const compact=tail=>sourcesFor([[o,{...offer(o,1,450),raw_content:'# '+o.name+
    '\nCurrent price: USD 450 Market: US In stock New unlocked 128 GB'+tail}]]);
  for(const tail of ['. Activation required','\nTrade-in required','\nTwo-year contract','. With an eligible plan']){
    const sources=compact(tail);
    assert.equal(evaluate(options,'phone',sources,now).price.o1.value,null,tail);
    const quote='Current price: USD 450 Market: US In stock New unlocked 128 GB';
    assert.ok(!validateClaim({sourceId:sources[0].id,optionId:o.id,key:'price',quote,value:450},sources));
  }
  assert.equal(evaluate(options,'phone',compact('. No activation required'),now).price.o1.value,450);
});
function review(o,id,type='Geekbench 6.3.0 single-core',number=2600,unit='points',method='iOS 18.3 default performance mode',host='www.pcmag.com'){
  return {title:o.name+' Review',url:'https://'+host+'/review/'+id,raw_content:'# '+o.name+' Review\n## Benchmarks\n'+type+' score: '+number+' '+unit+'\nMethod: '+method};
}
test('structured tests match same publisher, exact version, units and protocol; a different version or setup cannot pair',()=>{
  const a=review(options[0],1);
  const sources=sourcesFor([[options[0],a],[options[1],review(options[1],2,undefined,3200)]]);
  assert.equal(checkedBenchmarkGroups(sources).length,1);
  const g=checkedBenchmarkGroups(sources)[0];
  assert.deepEqual(g.map(m=>m.value),[2600,3200]);
  assert.ok(g.every(m=>sources.find(s=>s.id===m.sourceId).excerpt.includes(m.quote)));
  for(const b of [review(options[1],2,'Geekbench 6.4.0 single-core',3200),
    review(options[1],2,undefined,3200,'points','iOS 19 default performance mode'),
    review(options[1],2,undefined,3200,'points',undefined,'www.notebookcheck.net'),
    review(options[1],2,'Geekbench 6.3.0 multi-core',3200)]){
    assert.equal(checkedBenchmarkGroups(sourcesFor([[options[0],a],[options[1],b]])).length,0);
  }
});
test('benchmark database distinguishes individual submissions from explicit same-version aggregates',()=>{
  const geek=(o,i,aggregate)=>({title:o.name+' - Geekbench',url:'https://browser.geekbench.com/'+(aggregate?'ios_devices/mock-'+i:'v6/cpu/'+i),
    raw_content:'# '+o.name+'\n\n'+(2600+i*500)+'\n\nSingle-Core Score\n\n'+(6000+i*500)+'\n\nMulti-Core Score\n\nGeekbench 6.3.0 for iOS AArch64\n'+(aggregate?'Method: Average of submitted runs on iOS 18.3':'### System Information\n| Operating System | iOS 18.3 |')});
  const individual=sourcesFor(options.map((o,i)=>[o,geek(o,i,false)]));
  assert.equal(benchmarkCandidates(individual).length,4);
  assert.equal(checkedBenchmarkGroups(individual).length,0);
  const aggregates=sourcesFor(options.map((o,i)=>[o,geek(o,i,true)]));
  assert.equal(checkedBenchmarkGroups(aggregates).length,2);
});
test('gaming, daily use, housing transport and service research choose relevant topics; unrelated CPU tests cannot establish gaming value',()=>{
  const focuses=[['gaming','3DMark'],['video editing','video export'],['battery','battery rundown']];
  for(const [context,query] of focuses){
    const interest=researchInterests(context);
    assert.ok(searchPlan(options,'phone',interest).filter(j=>j.stage==='review').every(j=>j.query.includes(query)));
  }
  const service=validateOptions([{name:'Basic internet service'},{name:'Premium internet service'}]);
  assert.ok(searchPlan(service,'service',researchInterests('network performance latency')).filter(j=>j.stage==='review').every(j=>/download upload/.test(j.query)&&!/Geekbench/.test(j.query)));
  const sources=sourcesFor(options.flatMap((o,i)=>[
    [o,review(o,'cpu'+i,undefined,2600+i*500)],
    [o,review(o,'game'+i,'3DMark Wild Life Extreme v1.1',45+i*15,'fps','same graphics preset, default mode')],
    [o,offer(o,'retail'+i,400+i*100)]
  ]));
  const rows=evaluate(options,'phone',sources,now),pairedTests=checkedBenchmarkGroups(sources);
  const r={options,rows,sources,pairedTests,profile:'phone',mode:'live',context:'gaming price-to-performance',insightInterests:{review:true,performanceFocus:'gaming'}};
  const candidates=insightCandidates(r,r.insightInterests);
  assert.ok(candidates.some(c=>c.id==='workload-performance'&&/3DMark/.test(c.text)));
  const value=practicalValue(r,defaultSettings(r),'price',valueFor);
  assert.match(value.text,/fps per dollar/);assert.doesNotMatch(value.text,/Geekbench/);
  assert.match(value.perDollar,/fps per dollar/);
  assert.doesNotMatch(value.perDollar,/Geekbench|undefined/);
  const noGame={...r,pairedTests:pairedTests.filter(g=>!g[0].test.includes('3DMark'))};
  assert.equal(score(noGame,defaultSettings(noGame)).title,'Comparable performance needed');
});
test('missing facts cannot generate numeric placeholders; wrong evidence IDs rejected; actual zero still supported',async()=>{
  const opts=validateOptions([{name:'Elm Apartment'},{name:'Oak Apartment'}]);
  const sources=sourcesFor(opts.map((o,i)=>[o,{title:o.name,url:'https://example.com/'+i,
    raw_content:'# '+o.name+'\nMonthly rent: USD 1000\nSecurity deposit: USD 0'}]),opts);
  for(const s of sources)s.category='Provided website';
  const p=evidencePassages(sources,opts,'housing').filter(x=>x.optionId==='o1');
  const request=extractionRequest(opts[0],['rent','deposit','commute'],p);
  const schema=request.response_format.json_schema.properties.facts.items;
  assert.ok(!schema.properties.value);assert.ok(!schema.properties.key.enum.includes('commute'));
  const deposit=p.find(x=>x.criterion==='deposit');
  const raw=decodeStage({response:{facts:[{key:'deposit',evidenceId:deposit.id}],unknowns:['commute']}},request);
  assert.equal(validatedFacts(raw,opts[0],p,sources)[0].value,0);
  assert.throws(()=>decodeStage({response:{facts:[{key:'commute',value:0,evidenceId:deposit.id}],unknowns:[]}},request),/schema/);
  assert.equal(validatedFacts({facts:[{key:'rent',evidenceId:deposit.id}],unknowns:[]},opts[0],p,sources).length,0);
});

test('laptop offers match both RAM and SSD, and a generic selected purchase profile supports unknown brands',()=>{
  const laptops=validateOptions([{name:'ThinkPad X1 laptop'},{name:'Dell XPS 13 laptop'}]);
  const list=(o,i,ram,storage)=>({title:o.name+' buy',url:'https://www.bestbuy.com/site/laptop-'+i,published_date:'2026-12-09',
    raw_content:'# '+o.name+' buy\nCurrent purchase price: USD '+(1000+i*100)+'\nRAM: '+ram+' GB\nSSD: '+storage+' GB\nCondition: New\nMarket: United States\nIn stock'});
  let sources=sourcesFor([[laptops[0],list(laptops[0],1,16,512)],[laptops[1],list(laptops[1],2,32,512)]],laptops);
  let rows=evaluate(laptops,'laptop',sources,now);
  assert.equal(defaultSettings({profile:'laptop',options:laptops,rows}).comparable.price,undefined);
  sources=sourcesFor([[laptops[0],list(laptops[0],1,16,512)],[laptops[1],list(laptops[1],2,16,512)]],laptops);
  rows=evaluate(laptops,'laptop',sources,now);
  assert.equal(defaultSettings({profile:'laptop',options:laptops,rows}).comparable.price,true);
  const generic=validateOptions([{name:'Atlas 4',url:'https://example.com/atlas-4'},{name:'Atlas 5',url:'https://example.com/atlas-5'}]);
  const gs=[];
  generic.forEach((o,i)=>collect([{title:o.name+' purchase',url:o.url,published_date:'2026-12-09',
    raw_content:'# '+o.name+' purchase\nPurchase price: USD '+(150+i*100)+'\nCondition: New\nMarket: United States\nIn stock'}],o,now,gs,generic,{profile:'electronics'}));
  assert.equal(evaluate(generic,'electronics',gs,now).price.o1.value,150);
});
