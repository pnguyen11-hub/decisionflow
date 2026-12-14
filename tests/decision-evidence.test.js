// All names, URLs, offers, protocols and accounts in this file are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {research} from '../src/research.js';
import {validateOptions} from '../public/lib/domain.js';
import {collectResults} from '../src/sources.js';
import {evaluate,validateClaim} from '../public/lib/evidence.js';
import {recheckLegacy} from '../public/lib/local-report.js';
import {decisionEvidence} from '../public/lib/decision-evidence.js';
import {decisionPlan} from '../public/lib/decision-plan.js';
import {defaultSettings,score,performanceCriterion} from '../public/lib/scoring.js';
import {matchingBasis} from '../public/lib/criteria.js';
import {verifiedTestGroups} from '../public/lib/benchmarks.js';
import {replayFindings} from '../public/lib/observations.js';
const now='2026-12-11T10:00:00Z';
const phones=validateOptions([{name:'Pixel 30'},{name:'Pixel 31'}]);
const title='Pixel 30 vs Pixel 31';
const article=(raw_content,path='test',host='www.pcmag.com',heading=title)=>({title:heading,raw_content,url:'https://'+host+'/'+path,published_date:now});
async function replay(items,context='everyday battery charging smooth display',options=phones,profile='phone'){
  let n=0;
  const r=await research({options,profile,now,plan:[{stage:'offline replay',option:options[0],query:'fixture'}],
    search:async()=>{n++;return items;}});
  assert.equal(n,1);
  r.context=context;r.decisionPlan=decisionPlan(r);
  const s={...defaultSettings(r),...r.decisionPlan};
  const evidence=decisionEvidence(r,s);
  return {r,s,evidence,factor:topic=>evidence.find(f=>f.topic===topic)};
}
const protocol='Method: mixed use web browsing loop at 200 nits on Wi-Fi';
const review=article([
  '# '+title,'## Tests',protocol,'| Test | Pixel 31 | Pixel 30 |','|---|---|---|',
  '| Battery rundown test v2 | 12 hours | 11 hours |','| Geekbench 6 single-core | 3000 points | 2600 points |',
  '## Pixel 30','We found the screen easy to read outdoors.','We noticed the battery drained during calls.',
  '## Pixel 31','We found scrolling smooth during browsing.','We found the camera excellent for low-light photos.',
  '## Pixel 31 Pro','We noticed the screen lagged.','## More from us','We found the battery impressive.'
].join('\n'));
const specs=article([
  '# '+title,'| Field | Pixel 30 | Pixel 31 |','|---|---|---|',
  '| Weight | 150 grams | 174 grams |','| Native refresh rate | 60 Hz | 120 Hz |',
  '| Video playback | Up to 20 hours | Up to 26 hours |',
  '## Pixel 30','Fast-charge capable: Up to 50% charge in around 30 minutes with 20W adapter',
  '## Pixel 31','Fast-charge capable: Up to 50% charge in around 25 minutes with 40W adapter'
].join('\n'),'en-us/reference','support.google.com');

test('one response yields separately scoped official, independent and qualitative records with original citations',async()=>{
  const {r,s,factor}=await replay([specs,review]);
  assert.equal(r.sources.length,4);
  assert.deepEqual(Object.values(r.rows.grams).map(x=>x.value),[150,174]);
  assert.deepEqual(Object.values(r.rows.playback).map(x=>x.value),[20,26]);
  assert.ok(Object.values(r.rows).flatMap(Object.values).flatMap(c=>c.claims).every(c=>validateClaim(c,r.sources)));
  assert.equal(r.findings.length,4);
  assert.ok(!r.findings.some(f=>/lagged|impressive/.test(f.quote)));
  assert.deepEqual(factor('smoothness').comparable.map(m=>m.value),[60,120]);
  assert.deepEqual(factor('endurance').comparable.map(m=>m.value),[11,12]);
  assert.equal(factor('charging').status,'Conditions not matched');
  assert.equal(factor('charging').comparable.length,0);
  assert.equal(r.pairedTests.length,2);
  assert.ok(r.pairedTests.every(g=>g.every(m=>r.sources.some(x=>x.id===m.sourceId&&x.optionId===m.optionId&&x.excerpt.includes(m.quote)&&m.quote.includes(protocol)))));
  const result=score(r,s);
  for(const topic of ['endurance','smoothness']){
    const {key}=factor(topic);
    assert.equal(result.measured[key].topic,topic);
    assert.ok(result.comparable.includes(key));
    assert.deepEqual(s.customPriorities[key].ratings,{},'a measurement is never a personal rating');
  }
  assert.ok(result.missing.includes(factor('charging').key));
  assert.equal(r.rows.price.o1.value,null);
  assert.equal(r.evidenceNotes.length,0);
});

test('unsupported shared claims, other variants, promotional copy and wrong market cannot leak through',async()=>{
  const bad=article('# '+title+'\nThe battery lasted 100 hours.\n## Pixel 30 Pro\nWe found the screen impressive.\n## Pixel 31\nPixel 30 felt faster than Pixel 31.\nIt lasted a full day.\n## Sponsored\nWe found the display excellent.');
  const {r}=await replay([bad,{...specs,url:'https://support.google.com/en-ca/reference'},
    {...specs,url:'https://support.google.com/es-us/reference'},specs]);
  assert.equal(r.findings.length,0);
  assert.equal(r.sources.filter(s=>s.category==='Official').length,2);
  assert.ok(r.sources.every(s=>!s.url.includes('en-ca')));
  assert.ok(r.sourceDiagnostics.some(d=>/Outside/.test(d.reason)));
  assert.ok(r.sourceDiagnostics.some(d=>/Duplicate/.test(d.reason)));
  const forged=structuredClone(r.rows.grams.o1.claims[0]);forged.value=174;
  assert.equal(validateClaim(forged,r.sources),false);
  const variants=validateOptions([{name:'Aster Buds'},{name:'Aster Buds Plus'}]);
  const v=await replay([article('# Aster Buds Plus\nWe found the fit comfortable.','plus','www.pcmag.com','Aster Buds Plus')],'study',variants,'headphones');
  assert.deepEqual(v.r.findings.map(m=>m.optionId),['o2']);
});

test('a store title cannot assign unlabeled features from several starting prices to one model',()=>{
  // Stripped storefronts may lose the product names between consecutive cards.
  const parts=['12MP front camera','From $899\nOptical zoom options 1x, 2x, 4x',
    'From $699\n18MP front camera','Pixel 30 supports macro photography.',
    '| Feature | Pixel 30 | Pixel 31 |\n|---|---|---|\n| Native refresh rate | 60 Hz | 120 Hz |'];
  const source={id:'s1',optionId:'o1',category:'Official',model:'Pixel 30',
    title:'Buy Pixel 30',url:'https://store.google.com/us/product/pixel_30',
    excerpt:parts.join('\n\n'),scopeSections:parts.map((text,i)=>({
      heading:'',anchor:'',text,...(i===4?{column:1}:{})
    }))};
  const read=src=>decisionEvidence({options:phones,profile:'phone',sources:[src],
    insightInterests:{topics:['camera','smoothness']}}).flatMap(f=>f.records);
  const kept=read(source);
  assert.deepEqual(kept.filter(x=>x.topic==='camera').map(x=>x.quote),[parts[3]]);
  assert.deepEqual(kept.filter(x=>x.topic==='smoothness').map(x=>x.value),[60]);
  const single={...source,scopeSections:source.scopeSections.slice(0,2),excerpt:parts.slice(0,2).join('\n\n')};
  assert.ok(read(single).some(x=>x.value===12));
  assert.ok(source.excerpt.includes(parts[2]),'keep the original excerpt available for inspection');
});

test('a mixed storefront cannot fill basic rows, configurations or AI proposals from unlabeled cards',()=>{
  const sources=[];
  const raw='# Pixel 30\nFrom $899\n12MP front camera\nStarting at $699\n18MP front camera\nWeight: 179 grams\nVideo playback: Up to 29 hours\nCapacity: 128GB, 256GB';
  collectResults([article(raw,'us/product/pixel_30','store.google.com','Buy Pixel 30')],phones[0],now,sources,phones,{profile:'phone'});
  assert.equal(sources.length,1);
  const claim={key:'grams',optionId:'o1',sourceId:sources[0].id,quote:'Weight: 179 grams',value:179,extracted:true};
  assert.ok(sources[0].excerpt.includes(claim.quote));
  const stored={mode:'live',profile:'phone',date:now,options:phones,sources,facts:[claim],rows:{grams:{o1:{value:179}}}};
  assert.equal(recheckLegacy(stored).rows.grams.o1.value,null);
  assert.equal(stored.rows.grams.o1.value,179);
  for(const src of [sources[0],{...sources[0],mixedCatalog:undefined}]){
    assert.equal(validateClaim(claim,[src]),false);
    const rows=evaluate(phones,'phone',[src],now,[claim]);
    for(const key of ['grams','playback','capacity'])assert.equal(rows[key].o1.value,null);
    assert.equal(rows.capacity.o1.configurations?.length||0,0);
  }
  const table='| Feature | Pixel 30 | Pixel 31 |\n|---|---|---|\n| Weight | 180 grams | 190 grams |';
  const src={...sources[0],excerpt:raw+'\n'+table,scopeSections:[{heading:'',anchor:'',text:table,column:1}]};
  assert.equal(evaluate(phones,'phone',[src],now).grams.o1.value,180);
  src.scopeSections[0].column=2;
  assert.equal(evaluate(phones,'phone',[src],now).grams.o1.value,null);
});

test('preserves a disagreement and all duplicate references without turning an anecdote or opinion into a test',async()=>{
  const owner=(path,text)=>article(text,path,'reddit.com','Pixel 30 battery experience');
  const quote='I found the battery lasted all day at work.';
  const {r}=await replay([owner('a',quote),owner('b',quote.toUpperCase()),owner('c','I noticed the battery drained before lunch.\nShould I buy this phone?\nI heard it has excellent battery life.'),
    article('We found charging frustrating.\nWe found the screen easy to use.\nWe found the camera excellent.','a','www.pcmag.com','Pixel 30 review')]);
  const owners=replayFindings(r.sources).filter(f=>f.kind==='Owner experience');
  assert.equal(owners.length,2);assert.equal(owners[0].refs.length,2);
  assert.equal(owners[0].topic,'Battery life');assert.match(owners[1].quote,/before lunch/);
  assert.equal(r.findings.filter(f=>f.kind==='Review observation').length,3);
  assert.equal(r.pairedTests.length,0);
});

test('reject changed test value or column, mismatched methods and conflicts even with a real source ID',async()=>{
  const {r}=await replay([review]);
  assert.equal(verifiedTestGroups(r).length,2);
  const other=structuredClone(r);
  other.pairedTests[0][1].value=500;
  assert.equal(verifiedTestGroups(other).length,1);
  other.pairedTests[1][1].sourceId=other.pairedTests[1][0].sourceId;
  assert.equal(performanceCriterion(other),null);
  const divergent=article(review.raw_content.replace('11 hours','21 hours'),'another');
  const conflict=await replay([review,divergent]);
  assert.equal(conflict.factor('endurance').status,'Conflicting results');
  assert.equal(conflict.factor('endurance').comparable.length,0);
  const split=article(['# '+title,'## Pixel 30',protocol,'Battery rundown test v2: 10 hours','## Pixel 31',protocol.replace('200','400'),'Battery rundown test v2: 12 hours'].join('\n'));
  const v=await replay([split]);
  assert.equal(v.factor('endurance').status,'Conditions not matched');
  assert.equal(v.r.pairedTests.length,0);
  const unscoped=await replay([article(review.raw_content.replace(protocol,''))]);
  assert.equal(unscoped.r.pairedTests.length,0);
});

test('different lease terms block a verified rent comparison until explicit equivalent scenario quotes replace them',async()=>{
  const homes=validateOptions(['Elm Apartment','Oak Apartment'].map(name=>({name,url:'https://homes.example.com/units'})));
  const {r,s}=await replay([article('# Elm Apartment vs Oak Apartment\n## Elm Apartment\nMonthly rent: USD 1000\nLease term: 6 months\n## Oak Apartment\nMonthly rent: USD 950\nLease term: 12 months','units','homes.example.com','Elm Apartment vs Oak Apartment')],'remote work',homes,'housing');
  s.comparable.rent=true;s.budget=1250;
  assert.deepEqual(r.options.map(o=>r.rows.lease[o.id].value),[6,12]);
  assert.equal(matchingBasis(r,s,'rent'),false);
  assert.ok(score(r,s).ranked.every(o=>o.state==='Budget unknown'));
  s.assumedPrices={o1:1100,o2:1000};
  assert.equal(matchingBasis(r,s,'rent'),true);
});

test('contradictory prices on one listing stay in conflict and different sellers stay inspectable',()=>{
  const sources=[];
  const offer=(path,price)=>article('# Pixel 30\nCurrent price: USD '+price+'\nNew · 128 GB · unlocked\nIn stock\nMarket: US',path,'bestbuy.com','Pixel 30');
  collectResults([offer('listings/offer-a',500),offer('listings/offer-b',520)],phones[0],now,sources,phones,{profile:'phone'});
  const first=evaluate(phones,'phone',sources,now).price.o1;
  assert.equal(first.value,500);assert.equal(first.alternatives[0].value,520);
  collectResults([offer('listings/offer-a',530)],phones[0],now,sources,phones,{profile:'phone',extracted:true});
  const c=evaluate(phones,'phone',sources,now).price.o1;
  assert.equal(c.value,null);assert.equal(c.status,'Conflict');
  assert.deepEqual(c.claims.map(x=>x.value),[500,530]);
});

test('a comparison paragraph needs a distinct named sentence for each model, never a pronoun or a sibling',async()=>{
  const {r}=await replay([article('# '+title+'\nPixel 30 felt comfortable. Pixel 31 felt bulky. It felt noisy. Pixel 30 Pro felt quiet.')]);
  assert.deepEqual(r.findings.map(f=>[f.optionId,f.quote]),[['o1','Pixel 30 felt comfortable.'],['o2','Pixel 31 felt bulky.']]);
});

test('versioned scores with different configuration lines or multiple methods remain unpaired',async()=>{
  for(const extra of ['Configuration: 32 GB RAM','Method: other workload','Power mode: turbo']){
    const {r}=await replay([article('# '+title+'\n## Pixel 30\nConfiguration: 16 GB RAM\nGeekbench 6 CPU: 1000 points\nMethod: same default mode\n## Pixel 31\n'+extra+'\nGeekbench 6 CPU: 1200 points\nMethod: same default mode')]);
    assert.equal(r.pairedTests.length,0);
  }
});
