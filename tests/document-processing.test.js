import test from 'node:test';
import assert from 'node:assert/strict';
import {collect,alreadyCovered} from '../src/sources.js';
import {documentRecords,parseDocumentRecord,officialDocumentDetails,documentResource} from '../public/lib/document-records.js';
import {evaluate,validateClaim} from '../public/lib/evidence.js';
import {evidencePassages,extractionRequest,factDiagnostics} from '../src/staged-analysis.js';
import {benchmarkCandidates,checkedBenchmarkGroups} from '../src/benchmarks.js';
import {defaultSettings,score} from '../public/lib/scoring.js';
import {eligibleExtractSources} from '../src/extraction.js';
import {validateOptions} from '../public/lib/domain.js';
const now='2026-12-11T04:00:00Z';
const make=(names,urls=[])=>validateOptions(names.map((name,i)=>({name,url:urls[i]||''})));
const opts=make(['Dell XPS 13 laptop','Lenovo ThinkPad T14 Gen 6 AMD laptop']);
const o=opts[0];
function doc(o,url,body,title=o.name+' specifications'){
  return {url,title,raw_content:o.name+'\n'+body,published_date:'2026-12-10'};
}
const body='Display Display Size Resolution Touch Type Brightness Surface Aspect Ratio Contrast Ratio Color Gamut Refresh Rate Viewing Angle Key Features 13.4" FHD (1920x1200) IPS 400nits 60Hz 13.4" UHD (3840x2400) OLED 500nits 120Hz Touchscreen No\nMax Memory[1] Up to 32GB DDR5-5600\nStorage Type Disk Type Interface Offering Security SSD PCIe NVMe 256GB / 512GB / 1TB Opal 2.0 Notes: options vary\nWeight[2] Models Weight Models with standard cover Starting at 1.1 kg (2.43 lbs) Models with other cover Starting at 1.3 kg (2.87 lbs) Case Color black\nBattery Life[2] Configuration 1 MobileMark 25: up to 13 hr with 700 performance score @250nits Local video playback: up to 18 hr @150nits Alternate configuration 2 Local video playback: up to 12 hr @150nits Notes: [2] Configuration 1: 16GB DDR5, 57Wh battery Alternate configuration 2: 32GB DDR5, 52Wh battery All battery life claims differ.\nProcessor Name Cores Threads Base Frequency Max Frequency Cache Intel Core Ultra 7 258V 8 8 2.0GHz 4.8GHz cache Operating System Operating System Windows 11 Pro • Ubuntu Linux[1] • No preload operating system Notes: some options differ';
test('flattened document captures complete labeled table, contextual configurations and exact quote; no false base facts',()=>{
  const d=doc(o,'https://www.dell.com/specifications.pdf',body),sources=[];
  collect([d],o,now,sources,opts,{profile:'laptop'});
  const rows=evaluate(opts,'laptop',sources,now);
  assert.equal(rows.display.o1.value,13.4);
  assert.equal(rows.ram.o1.value,null);assert.equal(rows.ssd.o1.value,null);
  assert.equal(rows.weight.o1.value,null);assert.equal(rows.web.o1.value,null);assert.equal(rows.video.o1.value,null);assert.equal(rows.price.o1.value,null);
  assert.deepEqual(rows.ssd.o1.configurations,[256,512,1000]);
  const records=officialDocumentDetails(sources);
  assert.equal(records.length,7);
  for(const p of records)assert.ok(d.raw_content.includes(p.quote));
  const claim=rows.display.o1.claims[0];assert.ok(validateClaim(claim,sources));
  assert.equal(validateClaim({...claim,value:15},sources),false);
  const settings=defaultSettings({options:opts,profile:'laptop',mode:'live',rows,sources});
  settings.budget=1200;settings.limits.ram={operator:'min',value:16};settings.limits.ssd={operator:'min',value:512};
  assert.notEqual(score({options:opts,profile:'laptop',mode:'live',rows,sources},settings).ranked[0].state,'Eligible');
});
test('mixed-size table, missing row labels, wrong model and truncated capture cannot establish one uniform display',()=>{
  const mixed=body.replace('13.4" UHD','15.6" UHD');
  const sources=[];collect([doc(o,'https://www.dell.com/mixed.pdf',mixed)],o,now,sources,opts,{profile:'laptop'});
  assert.equal(evaluate(opts,'laptop',sources,now).display.o1.value,null);
  const cut=body.slice(0,body.indexOf('13.4" UHD'));
  assert.equal(documentRecords(cut).some(p=>p.documentRecord==='display-options'),false);
  const wrong=doc(o,'https://www.dell.com/mixed2.pdf',body+'\n# Dell XPS 15 laptop\nDisplay size: 15 inches');
  const other=[];collect([wrong],o,now,other,opts,{profile:'laptop'});
  assert.equal(officialDocumentDetails(other).length,0);
  assert.equal(parseDocumentRecord('display-table','|Size|Resolution|\n|13"|1920x1080|'),null);
});
test('exact named unit and plan rows retain currency and unit labels, no neighbor values or guessed merged cells',()=>{
  const homes=make(['Unit A','Unit B'],['https://example.com/a','https://example.com/b']);
  const listing={title:'Floor plans and lease pricing',url:'https://example.com/plans.pdf',published_date:'2026-12-10',
    raw_content:'# Floor plans\n| Unit | Monthly rent (USD) | Floor area (m²) | Lease term (months) | Security deposit (USD) |\n|---|---|---|---|---|\n| Unit A | 1000 | 50 | 12 | 200 |\n| Unit B | 1300 | 80 | 6 | 450 |'};
  const sources=[];for(const option of homes)collect([listing],option,now,sources,homes,{profile:'housing'});
  const rows=evaluate(homes,'housing',sources,now);
  assert.equal(rows.rent.o1.value,1000);assert.equal(rows.rent.o2.value,1300);assert.equal(rows.area.o1.value,538.2);
  assert.equal(rows.lease.o2.value,6);assert.equal(rows.deposit.o2.value,450);
  assert.ok(Object.values(rows).flatMap(Object.values).flatMap(c=>c.claims).every(c=>validateClaim(c,sources)));
  const p=evidencePassages(sources,homes,'housing').find(p=>p.optionId==='o2'&&p.criterion==='rent');
  assert.ok(p.verified);assert.match(p.compact,/1300/);assert.doesNotMatch(p.compact,/1000|450/);
  const services=make(['Basic plan','Premium plan'],['https://service.example.com/basic','https://service.example.com/premium']);
  const table={...listing,title:'Plan pricing',url:'https://service.example.com/plans.pdf',raw_content:'| Plan | Monthly fee (USD) | Contract term (years) | Upfront cost (USD) |\n|---|---|---|---|\n| Basic plan | 15 | 1 | 0 |\n| Premium plan | 35 | 2 | 10 |'};
  const ss=[];for(const option of services)collect([table],option,now,ss,services,{profile:'service'});
  const sr=evaluate(services,'service',ss,now);
  assert.equal(sr.monthly.o1.value,15);assert.equal(sr.term.o2.value,24);assert.equal(sr.upfront.o1.value,0);
  const invalid=[];collect([{...table,raw_content:table.raw_content.replace('Monthly fee (USD)','Monthly fee (EUR)').replace('| Premium plan | 35 | 2 | 10 |','| Premium plan | 35 || 10 |')}],services[1],now,invalid,services,{profile:'service'});
  assert.equal(evaluate(services,'service',invalid,now).monthly.o2.value,null);
});
test('flattened housing/service fields preserve labels and exact values, not old or conditional prices',()=>{
  const opts=make(['Elm Apartment','Oak Apartment'],['https://example.com/elm','https://example.com/oak']);
  const item=doc(opts[0],'https://example.com/elm.pdf','Monthly rent: USD 900 Floor area: 45 m² Lease term: 12 months Security deposit: USD 200');
  const src=[];collect([item],opts[0],now,src,opts,{profile:'housing'});
  const r=evaluate(opts,'housing',src,now);
  assert.equal(r.rent.o1.value,900);assert.equal(r.area.o1.value,484.4);assert.equal(r.lease.o1.value,12);
  const bad=[];collect([{...item,raw_content:item.raw_content.replace('Monthly rent: USD 900','Monthly rent: USD 900 excluding fees')}],opts[0],now,bad,opts,{profile:'housing'});
  assert.equal(evaluate(opts,'housing',bad,now).rent.o1.value,null);
});
test('same document copies deduplicate only equivalent evidence; conflicting revision remains and different URLs not conflated',()=>{
  const u='https://www.dell.com/specifications.PDF',copy='https://www.dell.com/specifications.pdf?v=11111111-2222-3333-4444-555555555555';
  const src=[],diagnostics=[],item=doc(o,u,body);
  collect([item,{...item,url:copy}],o,now,src,opts,{profile:'laptop',diagnostics});
  assert.equal(src.length,1);assert.equal(diagnostics.filter(d=>d.status==='duplicate').length,1);
  // Different genuine values at another version are retained, not silently merged.
  collect([{...item,url:copy,raw_content:item.raw_content.replaceAll('13.4"','14.0"')}],o,now,src,opts,{profile:'laptop',diagnostics});
  assert.equal(src.length,2);assert.equal(evaluate(opts,'laptop',src,now).display.o1.status,'Conflict');
  assert.notEqual(documentResource(u+'?version=2'),documentResource(u+'?version=1'));
  assert.equal(eligibleExtractSources([{results:[item,{...item,url:u.replace('.PDF','.pdf')}]}],opts).length,1);
});
test('benchmark identity needs exact model or official code AND exact processor; unpaired results are not rankings',()=>{
  const src=[];
  const code='AB1234';
  const spec=doc(o,'https://www.dell.com/specifications.pdf','Machine Type: '+code+'\n'+body);
  collect([spec],o,now,src,opts,{profile:'laptop'});
  assert.ok(src[0].identityNames.includes(code));
  const item={title:'AB1234 benchmark result',url:'https://browser.geekbench.com/v6/cpu/123456',raw_content:'Geekbench 6.3 for Windows x86\nSingle-Core Score: 2100\nMulti-Core Score: 9000\nModel Identifier: AB1234\nCPU: Intel Core Ultra 7 258V'};
  collect([item],o,now,src,opts,{profile:'laptop'});
  assert.equal(benchmarkCandidates(src).length,2);
  assert.equal(benchmarkCandidates(src)[0].processor,'Intel Core Ultra 7 258V');
  assert.equal(checkedBenchmarkGroups(src).length,0);
  const count=src.length;
  collect([{...item,url:item.url+'7',raw_content:item.raw_content.replace('258V','268V')}],o,now,src,opts,{profile:'laptop'});
  collect([{...item,url:item.url+'8',raw_content:item.raw_content.replace('AB1234','AB12345')}],o,now,src,opts,{profile:'laptop'});
  assert.equal(src.length,count);
});
test('transportation table retains exact routes and explicit currencies, not unrelated trip costs',()=>{
  const opts=make(['Campus bus route','Campus shuttle route'],['https://example.com/bus','https://example.com/shuttle']);
  const item={url:'https://example.com/fares.pdf',title:'Route fare table',published_date:'2026-12-10',raw_content:'| Route | One-way fare (USD) | One-way commute (minutes) | Monthly cost (USD) |\n|---|---|---|---|\n| Campus bus route | 2 | 20 | 30 |\n| Campus shuttle route | 4 | 10 | 60 |'};
  const src=[];for(const o of opts)collect([item],o,now,src,opts,{profile:'transport'});
  const r=evaluate(opts,'transport',src,now);
  assert.equal(r.trip.o1.value,2);assert.equal(r.trip.o2.value,4);assert.equal(r.commute.o2.value,10);
  assert.equal(r.monthly.o1.value,30);
});

test('an expired fee from a named table keeps the date warning and stays unknown',()=>{
  const plans=make(['City Basic plan','City Plus plan'],['https://example.com/basic','https://example.com/plus']);
  const item={title:'Plan prices',url:'https://example.com/fees.pdf',published_date:'2025-01-01',
    raw_content:'| Plan | Monthly fee (USD) |\n|---|---|\n| City Basic plan | 15 |'};
  const sources=[];
  collect([item],plans[0],now,sources,plans,{profile:'service'});
  const fee=evaluate(plans,'service',sources,now).monthly.o1;
  assert.equal(fee.claims.length,1);
  assert.equal(fee.value,null);
  assert.equal(fee.status,'Limited');
  assert.match(fee.reason,/date/);
});
