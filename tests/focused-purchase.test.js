import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {validateOptions} from '../public/lib/domain.js';
import {searchPlan,purchaseTarget,cacheCandidates} from '../public/lib/research-plan.js';
import {collect,sourceRank,alreadyCovered} from '../src/sources.js';
import {evaluate,validateClaim} from '../public/lib/evidence.js';
import {retailOffer} from '../public/lib/offers.js';
import {defaultSettings,restoreSettings,score,valueFor} from '../public/lib/scoring.js';
import {attachDetails} from '../public/lib/local-report.js';
import {compatibilitySummary,plainEvidence} from '../public/lib/compatibility.js';
import {matchingBasis} from '../public/lib/criteria.js';
const now='2026-12-10T22:39:00Z';
const options=validateOptions([{name:'Dell XPS 13 laptop'},{name:'Lenovo ThinkPad T14 Gen 6 AMD laptop'}]);
const interests={price:true,review:true,performanceFocus:'productivity',purchaseCondition:'new',purchaseTarget:{ram:16,ssd:512}};
test('official catalog and root domains, target sizes, no personal budget in provider queries',()=>{
  const jobs=searchPlan(options,'laptop',{...interests,budget:1200});
  assert.ok(jobs.length<=8);
  assert.ok(jobs.find(j=>j.option.id==='o2'&&j.stage==='specifications').domains.includes('psref.lenovo.com'));
  assert.ok(jobs.find(j=>j.option.id==='o2'&&j.stage==='specifications').domains.includes('lenovo.com'));
  assert.ok(jobs.filter(j=>j.stage.startsWith('price')).every(j=>/16 GB RAM 512 GB SSD/.test(j.query)&&!j.query.includes('1200')));
  assert.ok(jobs.filter(j=>j.stage==='review').every(j=>/Geekbench 6/.test(j.query)&&!/PCMark/.test(j.query)));
  assert.deepEqual(purchaseTarget({ram:16,ssd:'512',budget:1200,token:'x'},'laptop'),{ram:16});
  assert.deepEqual(purchaseTarget({ram:16,ssd:512},'housing'),{});
  assert.ok(cacheCandidates(options,'laptop',jobs).some(j=>j.query.includes('official support tech specs')));
});
test('exact manufacturer product reference outranks general support, without accepting an Intel sibling',()=>{
  const o=options[1],base={title:'Lenovo ThinkPad T14 Gen 6 AMD',url:'https://psref.lenovo.com/Product/ThinkPad/T14_Gen_6_AMD',raw_content:'# ThinkPad T14 Gen 6 AMD\n## Platform Specifications\nWeight: 1.38 kg\nBase memory: 16 GB\nStandard SSD: 512 GB'};
  const general={...base,url:'https://support.lenovo.com/product',raw_content:'# ThinkPad T14 Gen 6 AMD\n## Contact support\nHelp and resources.'};
  assert.ok(sourceRank(base,o)>sourceRank(general,o));
  const sources=[],diagnostics=[];collect([base,{...base,url:'https://psref.lenovo.com/Intel',title:'ThinkPad T14 Gen 6 Intel',raw_content:base.raw_content.replaceAll('AMD','Intel')}],o,now,sources,options,{profile:'laptop',diagnostics});
  assert.equal(sources.length,1);assert.equal(diagnostics.length,1);
  assert.equal(evaluate(options,'laptop',sources,now).weight.o2.value,1.38);
});
function listing(o,n,price,ram,ssd,condition='New'){
  return {title:o.name+' exact offer',url:'https://www.bestbuy.com/site/'+n,published_date:'2026-12-10',raw_content:'# '+o.name+' exact offer\nCurrent purchase price: USD '+price+'\n'+ram+' GB RAM, '+ssd+' GB SSD\nCondition: '+condition+'\nMarket: United States\nIn stock'};
}
test('choose exact matching qualified 16/512 offers over cheaper underspecified hardware; preserve strict citations',()=>{
  const sources=[];
  for(const [i,o] of options.entries()){
    collect([listing(o,i+'-small',600,8,256),listing(o,i+'-qualified',1000+i*100,16,512)],o,now,sources,options,{profile:'laptop'});
  }
  const rows=evaluate(options,'laptop',sources,now,[],interests);
  assert.deepEqual(options.map(o=>rows.price[o.id].value),[1000,1100]);
  assert.ok(Object.values(rows.price).flatMap(c=>c.claims).every(c=>validateClaim(c,sources)));
  assert.ok(alreadyCovered(searchPlan(options,'laptop',interests).find(j=>j.stage==='price'),sources,'laptop',options,interests));
  const weak=evaluate(options,'laptop',sources,now,[],{...interests,purchaseTarget:{ram:32,ssd:512}});
  assert.equal(weak.price.o1.value,null);
  const item=listing(options[0],3,1000,16,512),src={url:item.url,model:options[0].name,category:'Marketplace'};
  assert.equal(retailOffer(item.raw_content.replace('16 GB RAM','16/32 GB RAM'),src),null);
  assert.equal(retailOffer(item.raw_content.replace('512 GB SSD','512 GB or 1 TB SSD'),src),null);
  assert.deepEqual(retailOffer(item.raw_content.replace('RAM, ','RAM '),src)?.hardware,{ram:16,ssd:512});
});
test('budget and minimums survive new report attachment and restored settings; manual config is clearly an assumption',()=>{
  let r={id:'mock',profile:'laptop',mode:'live',date:now,context:'coding',options,sources:[],facts:[],rows:evaluate(options,'laptop',[],now)};
  r=attachDetails(r,{options:[],budget:'1200',purchaseTarget:{ram:16,ssd:512},purchaseCondition:'new'});
  let s=defaultSettings(r);
  assert.equal(s.budget,1200);assert.deepEqual(s.limits,{ram:{operator:'min',value:16},ssd:{operator:'min',value:512}});
  assert.equal(restoreSettings(r,{}).budget,1200);
  s.assumedPrices.o1=1100;s.scenarioHardware.o1={ram:16,ssd:512};
  assert.ok(score(r,s).ranked.find(o=>o.id==='o1').issues.some(i=>i.label==='Standard SSD'));
  s.scenarioHardwareConfirmed.o1=true;
  assert.equal(score(r,s).ranked.find(o=>o.id==='o1').state,'Eligible');
  assert.equal(score(r,s).assumed,true);assert.equal(r.rows.price.o1.value,null);
  assert.equal(valueFor(r,s,'ssd','o1'),512);
  s.assumedPrices.o2=1150;s.scenarioHardware.o2={ram:32,ssd:512};s.scenarioHardwareConfirmed.o2=true;s.comparable.price=true;
  assert.equal(matchingBasis(r,s,'price'),false);
  s.assumedPrices.o1=1250;assert.equal(score(r,s).ranked.find(o=>o.id==='o1').state,'Over budget');
  s.userEvidence.o1={url:'https://example.com/offer',notes:'User note only'};
  assert.deepEqual(restoreSettings(r,JSON.parse(JSON.stringify(s))).userEvidence,s.userEvidence);
});
test('manual notes have separate provenance and never replace researched values; clean display leaves original quote unchanged',()=>{
  const source={id:'s1',optionId:'o1',category:'Official',title:options[0].name,model:options[0].name,retrieved:now,published:null,excerpt:'Weight: 1.2 kg',url:'https://dell.com/product'};
  const manual={id:'u1',optionId:'o1',category:'User document',title:'My notes',retrieved:now,published:null,excerpt:'Weight: 1.6 kg'};
  assert.equal(evaluate(options,'laptop',[source,manual],now).weight.o1.value,1.2);
  assert.equal(evaluate(options,'laptop',[manual],now).weight.o1.status,'User-provided');
  const original='# Lenovo devices supported for upgrade to Windows 11 25H2\n#### ThinkPad T14 Gen 6 AMD';
  assert.match(compatibilitySummary({kind:'Official supported-device list',quote:original}),/Windows 11 25H2/);
  assert.ok(!compatibilitySummary({kind:'Official supported-device list',quote:original}).includes('#'));
  assert.equal(plainEvidence('**macOS**'),'macOS');
});
test('local budget prefers a shared configuration both buyers can afford over a cheaper combined but over-limit pair',()=>{
  const sources=[];
  for(const [i,o] of options.entries()){
    collect([listing(o,i+'-a',i===0?500:1300,16,512),listing(o,i+'-b',1100,16,1000)],o,now,sources,options,{profile:'laptop'});
  }
  const without=evaluate(options,'laptop',sources,now,[],interests);
  assert.deepEqual(options.map(o=>without.price[o.id].value),[500,1300]);
  const local=evaluate(options,'laptop',sources,now,[],{...interests,localBudget:1200});
  assert.deepEqual(options.map(o=>local.price[o.id].value),[1100,1100]);
  assert.ok(Object.values(local.price).flatMap(c=>c.claims).every(c=>validateClaim(c,sources)));
});
