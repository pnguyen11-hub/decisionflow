import test from 'node:test';
import assert from 'node:assert/strict';
import {validateOptions} from '../public/lib/domain.js';
import {evaluate,validateClaim} from '../public/lib/evidence.js';
import {collect} from '../src/sources.js';
import {hardwareField,hardwareSection,exactMass} from '../public/lib/hardware.js';
import {officialIdentityNames,otherModel,matchesOption} from '../public/lib/identity.js';
import {compatibilityEvidence} from '../public/lib/compatibility.js';
import {searchPlan,cacheCandidates,researchInterests} from '../public/lib/research-plan.js';
import {defaultSettings,score,confirmedPurchaseHardware,performanceCriterion,valueFor} from '../public/lib/scoring.js';
import {checkedBenchmarkGroups} from '../src/benchmarks.js';
import {validReport} from '../public/lib/storage.js';
const now='2026-12-10T22:39:00.000Z';
const make=names=>validateOptions(names.map(name=>({name})));
const laptops=make(['MacBook Air 13-inch M4','Lenovo ThinkPad T14 Gen 6 AMD laptop']);
const source=(o,raw,url='https://support.apple.com/mock',title=o.name+' technical specifications')=>({title,url,raw_content:raw,published_date:'2026-12-09'});
const only=(o,item,profile='laptop')=>{const src=[];collect([item],o,now,src,[o],{profile});return src;};
const vals=r=>Object.fromEntries(Object.entries(r).map(([k,row])=>[k,row.o1.value]));
test('official memory/storage section separates base and available tiers, normalizes pounds and battery methods',()=>{
  const item=source(laptops[0],'# MacBook Air (13-inch, M4)\n### Memory\n* 16GB unified memory\n* **Configurable to:**\n* 24GB or 32GB\n### Storage4\n* 256GB SSD\n* **Configurable to:**\n* 512GB, 1TB, or 2TB\n### Size and Weight\n* **Weight:** 2.7 pounds (1.24 kg)7\n### Display\n13.6-inch (diagonal) LED-backlit display with IPS technology\n### Battery and Power3\nUp to 18 hr video streaming\nUp to 15 hours wireless web');
  const src=only(laptops[0],item),r=evaluate(laptops,'laptop',src,now);
  assert.deepEqual(vals(r),{price:null,display:13.6,weight:1.24,ram:16,ssd:256,web:15,video:18});
  assert.deepEqual(r.ram.o1.configurations,[16,24,32]);assert.deepEqual(r.ssd.o1.configurations,[256,512,1000,2000]);
  assert.ok(Object.values(r).flatMap(Object.values).flatMap(c=>c.claims).every(c=>validateClaim(c,src)));
  assert.equal(exactMass('Weight: 2 pounds (5 kg)','weight'),null);
  assert.equal(exactMass('Shipping weight: 2 lb.','weight'),null);
});
test('unlabeled configuration lists, optional upgrades, maximum memory and ambiguous quantities never become base values',()=>{
  assert.deepEqual(hardwareSection('ram','Memory','16GB or 32GB'),{base:null,configurations:[16,32]});
  assert.equal(hardwareField('ram','Maximum supported memory: 64 GB'),null);
  assert.equal(hardwareField('ssd','Configurable to 2 TB SSD'),null);
  assert.equal(hardwareField('ram','Base memory: 16GB or 32GB'),null);
  assert.equal(hardwareField('ssd','Standard SSD: 1 TB'),1000);
  const src=only(laptops[0],source(laptops[0],'# MacBook Air 13-inch M4\n### Memory\n16GB or 32GB\n### Storage\n512 GB or 1 TB'));
  const r=evaluate(laptops,'laptop',src,now);
  assert.equal(r.ram.o1.value,null);assert.deepEqual(r.ram.o1.configurations,[16,32]);
  assert.equal(r.ssd.o1.value,null);assert.deepEqual(r.ssd.o1.configurations,[512,1000]);
});
test('source-grounded manufacturer code aliases are accepted only with explicit model and processor binding',()=>{
  const o=laptops[1],u='https://psref.lenovo.com/mock/AB12';
  const item=source(o,'# AB12\nModel: ThinkPad T14 Gen 6 AMD\nMachine type: AB12\n## Technical specifications\n| Base memory | 16 GB |\n| Standard SSD | 1 TB |\n| Weight | 1.3 kg |',u,'AB12 technical specifications');
  assert.ok(officialIdentityNames(item,o).includes('AB12'));
  const src=only(o,item);assert.equal(src.length,1);
  const r=evaluate(laptops,'laptop',src,now);
  assert.equal(r.ram.o2.value,16);assert.equal(r.ssd.o2.value,1000);assert.equal(r.weight.o2.value,1.3);
  assert.equal(only(o,{...item,raw_content:item.raw_content.replace('Gen 6 AMD','Gen 6 Intel')}).length,0);
  assert.equal(only(o,{...item,raw_content:item.raw_content.replace('Gen 6 AMD','Gen 5 AMD')}).length,0);
  assert.equal(only(o,{...item,raw_content:'# AB12\n## Technical specifications\nBase memory: 16 GB'}).length,0);
  assert.ok(otherModel('ThinkPad T14 Gen 6 Intel',o.name));assert.equal(matchesOption('ThinkPad T14 Gen 5 AMD',o.name),false);
});
test('official scoped model support list preserves exact variant, not unrelated hardware or unsupported list',()=>{
  const o=laptops[1],item=source(o,'# Lenovo devices supported for upgrade to Windows 11\n### Supported Systems\n#### ThinkPad\nT14s Gen 6 AMD\nT14 Gen 5 AMD\nT14 Gen 6 Intel\nT14 Gen 6 AMD\nT16 Gen 6 AMD','https://support.lenovo.com/mock','Lenovo devices supported for upgrade to Windows 11');
  const src=only(o,item);assert.equal(src.length,1);
  const compat=compatibilityEvidence({sources:src});assert.equal(compat.length,1);assert.match(compat[0].quote,/T14 Gen 6 AMD/);
  assert.equal(evaluate(laptops,'laptop',src,now).ram.o2.value,null);
  assert.equal(only(o,{...item,raw_content:item.raw_content.replace('T14 Gen 6 AMD\n','T14 Gen 6 Intel\n')}).length,0);
  assert.equal(only(o,{...item,raw_content:item.raw_content.replace('#### ThinkPad','#### Unsupported systems')}).length,0);
});
test('mixed laptop manufacturer battery ratings are context, independent battery is a distinct priority; cross platform plan avoids PCMark',()=>{
  const interests=researchInterests('Coding, productivity, battery life, software compatibility, price');
  const plan=searchPlan(laptops,'laptop',interests);
  assert.equal(plan.length,8);assert.ok(plan.filter(x=>x.stage==='review').every(x=>/cross platform.*productivity/.test(x.query)&&!/PCMark/.test(x.query)));
  assert.equal(plan.filter(x=>x.stage==='battery review').length,2);assert.ok(plan.filter(x=>x.stage==='specifications').every(x=>/supported software/.test(x.query)));
  assert.ok(plan.find(x=>x.stage==='specifications'&&x.option.id==='o2').domains.includes('psref.lenovo.com'));
  assert.ok(cacheCandidates(laptops,'laptop',plan).some(x=>/PCMark productivity/.test(x.query)));
  const rows=evaluate(laptops,'laptop',[],now),r={options:laptops,rows,profile:'laptop',mode:'live',context:'Coding, battery life and software compatibility',sources:[]};
  const s=defaultSettings(r);assert.equal(s.weights.batteryTest,5);assert.equal(s.weights.performance,5);assert.equal(s.weights.web,0);
  assert.ok(Object.values(s.customPriorities).some(x=>/Compatibility/.test(x.label)));
});
test('benchmark scoring rejects PCMark for Mac comparisons and uses only equivalent cross-platform CPU and battery tests',()=>{
  const src=laptops.map((o,i)=>({id:'s'+(i+1),optionId:o.id,model:o.name,title:o.name,url:'https://notebookcheck.net/mock'+i,category:'Independent review',scopeSections:[
    {heading:'',anchor:'',text:'Geekbench 6.3 single-core score: '+[2000,2100][i]+' points\nMethod: same test setup'},
    {heading:'',anchor:'',text:'PCMark 10 productivity score: '+[4000,5000][i]+' points\nMethod: same test setup'},
    {heading:'',anchor:'',text:'Wi-Fi battery rundown test v2: '+[12,9][i]+' hours\nMethod: 150 nits same browsing loop'}
  ]})).map(s=>({...s,excerpt:s.scopeSections.map(p=>p.text).join('\n\n')}));
  const r={options:laptops,profile:'laptop',sources:src,rows:evaluate(laptops,'laptop',[],now),pairedTests:checkedBenchmarkGroups(src),insightInterests:{performanceFocus:'productivity'}};
  assert.match(performanceCriterion(r).label,/Geekbench/);
  assert.match(performanceCriterion(r,'battery').label,/rundown/);
  assert.equal(valueFor(r,defaultSettings(r),'batteryTest','o1'),12);
  r.pairedTests=r.pairedTests.filter(g=>/PCMark/.test(g[0].test));
  assert.equal(performanceCriterion(r),null);
});
test('a current priced hardware configuration must be linked to the same exact offer, not an available upgrade',()=>{
  const base=source(laptops[0],'# MacBook Air 13-inch M4\n### Storage\n256GB SSD\nConfigurable to:\n512GB or 1TB\n### Memory\n16GB unified memory\nConfigurable to:\n24GB or 32GB');
  const src=only(laptops[0],base);
  let rows=evaluate(laptops,'laptop',src,now);let r={options:laptops,profile:'laptop',mode:'live',rows,sources:src};
  let s=defaultSettings(r);s.limits.ssd={operator:'min',value:512};s.limits.ram={operator:'min',value:16};s.budget=1200;
  assert.ok(score(r,s).ranked[0].issues.some(i=>/not a confirmed/.test(i.detail)));
  const offer=source(laptops[0],'# MacBook Air 13-inch M4 buy\nCurrent purchase price: USD 1100\nRAM: 16 GB\nSSD: 512 GB\nCondition: New\nMarket: United States\nIn stock','https://www.bestbuy.com/mock/offer','MacBook Air 13-inch M4 buy');
  collect([offer],laptops[0],now,src,laptops,{profile:'laptop'});rows=evaluate(laptops,'laptop',src,now);r={...r,rows};
  assert.equal(rows.ssd.o1.value,256);
  assert.equal(confirmedPurchaseHardware(r,'o1').ssd,512);
  assert.equal(score(r,s).ranked.find(x=>x.id==='o1').state,'Eligible');
  const invalid={...offer,url:offer.url+'2',raw_content:offer.raw_content.replace('RAM: 16 GB','RAM: 16 GB or 32 GB')};
  assert.equal(evaluate(laptops,'laptop',only(laptops[0],invalid),now).price.o1.value,null);
  rows.price.o1.purchaseConfiguration={ram:64,ssd:2000};assert.equal(confirmedPurchaseHardware(r,'o1').ssd,512);
});
test('alternate units and labeled tables work for apartments and services without transferring unrelated claims',()=>{
  const homes=make(['Elm Apartment','Oak Apartment']),h=only(homes[0],source(homes[0],'# Elm Apartment\n## Specifications\n| Interior area | 50 m² |\n| One-way commute | 1 hour 5 min |\n| Lease term | 1 year |','https://example.com/elm'), 'housing');
  h.forEach(x=>x.category='Provided website');
  const rows=evaluate(homes,'housing',h,now);assert.equal(rows.area.o1.value,538.2);assert.equal(rows.commute.o1.value,65);assert.equal(rows.lease.o1.value,12);
  const services=make(['Basic plan','Premium plan']),s=only(services[0],source(services[0],'# Basic plan\n## Terms\n| Contract term | 2 years |\n| Monthly cost | USD 20 |','https://example.com/basic'),'service');
  s.forEach(x=>x.category='Provided website');const sr=evaluate(services,'service',s,now);assert.equal(sr.term.o1.value,24);assert.equal(sr.monthly.o1.value,20);
});
test('a bare quantity does not create both hardware facts or lend sibling variant facts',()=>{
  assert.equal(hardwareField('ram','Base: 16 GB'),null);
  assert.equal(hardwareField('ssd','Base: 16 GB'),null);
  const o=laptops[1],item=source(o,'# ThinkPad T14 Gen 6 AMD\n## Technical specifications\nBase memory: 16 GB\n## ThinkPad T14 Gen 6 (Intel)\nBase memory: 64 GB','https://psref.lenovo.com/mock','Lenovo ThinkPad T14 Gen 6 AMD specifications');
  const src=only(o,item);const rows=evaluate(laptops,'laptop',src,now);
  assert.notEqual(rows.ram.o2.value,64);
  assert.ok(otherModel('ThinkPad T14 Gen 6 (Intel)',o.name));
  assert.equal(matchesOption('Random unrelated page','A laptop'),false);
});
