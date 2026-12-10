import test from 'node:test';
import assert from 'node:assert/strict';
import { collect } from '../src/sources.js';
import { evaluate,validateClaim } from '../public/lib/evidence.js';
import { validateOptions } from '../public/lib/domain.js';
import { evidencePassages, stagedAnalysis } from '../src/staged-analysis.js';
const now='2026-12-10T07:15:34Z';
function sourceFor(names,title,text,profile){
  const options=validateOptions(names.map(name=>({name,url:'https://example.com/website'})));
  const sources=[];
  for(const option of options)collect([{title,url:'https://example.com/website',published_date:'2026-12-09',raw_content:text}],option,now,sources,options);
  return {options,sources,rows:evaluate(options,profile,sources,now)};
}

test('families split labeled Markdown sections and never assign unlabeled repeated values by order',()=>{
  const {options,sources,rows}=sourceFor(['Atlas 4','Atlas 5'],'Atlas 4 and Atlas 5 specifications',
    ['# Atlas 4 and Atlas 5 specifications','Storage','**Atlas 4**','* 128GB','* 256GB','**Atlas 5**','* 256GB','* 512GB',
     'Weight and Dimensions','**Atlas 4**','Weight: 170 grams','**Atlas 5**','Weight: 205 grams',
     'Power and Battery','**Video playback**','Up to 12 hours','**Video playback**','Up to 25 hours',
     '## Advertisement','Weight: 999 grams'].join('\n'),'phone');
  assert.equal(rows.grams.o1.value,170);assert.equal(rows.grams.o2.value,205);
  assert.equal(rows.playback.o1.value,null);assert.equal(rows.playback.o2.value,null);
  assert.ok(sources.every(s=>!s.excerpt.includes('999 grams')));
  assert.ok(sources[0].excerpt.includes('**Atlas 4**'));
  const claim=rows.grams.o1.claims[0];
  assert.ok(validateClaim(claim,sources));
  assert.equal(validateClaim({...claim,value:205},sources),false);
  assert.equal(validateClaim({...claim,optionId:options[1].id},sources),false);
});

test('generic service and housing plans use exact headings and selected columns',()=>{
  const table=sourceFor(['Basic plan','Premium plan'],'Basic plan vs Premium plan',
    ['# Compare plans','| Metric | Basic plan | Premium plan |','|---|---|---|','| Monthly cost | USD 15 | USD 25 |',
     '| Contract term | 12 months | 6 months |','| Upfront cost | USD 10 | USD 40 |'].join('\n'),'service');
  assert.equal(table.rows.monthly.o1.value,15);
  assert.equal(table.rows.monthly.o2.value,25);
  assert.equal(table.rows.term.o2.value,6);
  assert.match(table.rows.monthly.o1.claims[0].quote,/\| Metric \| Basic plan \| Premium plan/);
  assert.equal(validateClaim({...table.rows.monthly.o1.claims[0],value:25},table.sources),false);
  const housing=sourceFor(['Elm Apartment','Oak Apartment'],'Elm Apartment and Oak Apartment',
    ['# Floor plans','## Elm Apartment','### Pricing','Monthly rent: USD 1000','Floor area: 700 sq ft.',
     '## Oak Apartment','### Pricing','Monthly rent: USD 1400','Floor area: 950 sq ft.'].join('\n'),'housing');
  assert.equal(housing.rows.rent.o1.value,1000);assert.equal(housing.rows.rent.o2.value,1400);
  assert.equal(housing.rows.area.o1.value,700);assert.equal(housing.rows.area.o2.value,950);
});

test('single product title cannot inherit a sibling subsection or an unlabeled comparison column',()=>{
  const {rows}=sourceFor(['Atlas 4','Atlas 5'],'Atlas 4 Technical Specifications',
    ['# Atlas 4 Technical Specifications','## Atlas 5','### Weight','Weight: 210 grams','### Display','Display size: 7 in',
      '## Atlas 4','### Weight','Weight: 170 grams','## Compare other models','| Metric | Model X | Model Y |','|---|---|---|',
      '| Display size | 8 in | 9 in |'].join('\n'),'phone');
  assert.equal(rows.grams.o1.value,170);assert.equal(rows.display.o1.value,null);
});

test('criterion selection prefers exact, relevant quotes and never sends linked menus or irrelevant prices',()=>{
  const {options,sources}=sourceFor(['Basic plan','Premium plan'],'Basic plan vs Premium plan',
    ['# Compare plans','## Basic plan','[Pricing](https://example.com/pricing)','1. [Home](https://example.com/)',
     'Historical price: USD 10','Monthly cost: USD 15','Contract term: 12 months','Upfront cost: USD 10',
     '## Premium plan','Monthly cost: USD 25','Contract term: 6 months','Upfront cost: USD 40',
     '## Related products','Monthly cost: USD 300'].join('\n'),'service');
  const selected=evidencePassages(sources,options,'service',{priorityKeys:['monthly']});
  assert.ok(selected.length>=6);
  assert.equal(selected[0].criterion,'monthly');
  assert.ok(selected.every(p=>!/Historical price|\[Home\]|\[Pricing\]|USD 300/.test(p.quote)));
  assert.ok(selected.every(p=>p.verified));
});

test('schema success with low factual acceptance is partial, never cached as a successful extraction',async()=>{
  const {options,sources}=sourceFor(['Basic plan','Premium plan'],'Basic plan vs Premium plan',
    ['# Compare plans','## Basic plan','Monthly cost: USD 15','Contract term: 12 months','Upfront cost: USD 10',
     '## Premium plan','Monthly cost: USD 25','Contract term: 6 months','Upfront cost: USD 40'].join('\n'),'service');
  const passages=evidencePassages(sources,options,'service');
  let calls=0; const cacheData=new Map();
  const cache=async msg=>msg.op==='get'?{value:cacheData.get(msg.key)}:cacheData.set(msg.key,msg.value);
  const ai={run:async(_,req,detail)=>{
    calls++;if(!detail.optionId) return {response:{first:'monthly',second:'upfront',third:'term'}};
    const get=k=>passages.find(p=>p.optionId===detail.optionId&&p.criterion===k).id;
    return {response:{facts:[
      {key:'monthly',value:999,evidenceId:get('monthly')},
      {key:'upfront',value:999,evidenceId:get('upfront')},
      {key:'term',value:detail.optionId==='o1'?12:6,evidenceId:get('term')}
    ],unknowns:[]}};
  }};
  const a=await stagedAnalysis(sources,options,'service',ai,cache,[]);
  assert.equal(a.analysisStatus.state,'partial');
  assert.equal(a.analysisStatus.accepted,2);assert.equal(a.analysisStatus.proposed,6);
  assert.equal(a.analysisStatus.extraction[0].rejected.length,2);
  assert.equal(a.rows.monthly.o1.value,15);assert.ok([...cacheData.keys()].some(k=>k.startsWith('diagnostic:')));
  const before=calls;await stagedAnalysis(sources,options,'service',ai,cache,[]);
  assert.ok(calls>=before+2); // explicit second invocation retries only incomplete stages.
});

test('plain sibling headings on a single-title page cannot lend values to the target',()=>{
  const {rows}=sourceFor(['Atlas 4','Atlas 5'],'Atlas 4 Specifications',
    ['# Atlas 4 Specifications','**Atlas 5**','Weight and Dimensions','Weight: 205 grams',
      '**Atlas 4**','Weight: 170 grams','Display size: 6.1 in'].join('\n'),'phone');
  assert.equal(rows.grams.o1.value,170);
  assert.equal(rows.display.o1.value,6.1);
});

test('a selected model column is the only value sent to AI, while its full row remains cited',async()=>{
  const {options,sources,rows}=sourceFor(['Basic plan','Premium plan'],'Basic plan and Premium plan',
    ['| Metric | Basic plan | Premium plan |','|---|---|---|','| Monthly cost | USD 15 | USD 25 |'].join('\n'),'service');
  const selected=evidencePassages(sources,options,'service');
  const {extractionRequest}=await import('../src/staged-analysis.js');
  const p=selected.filter(x=>x.optionId==='o1');
  assert.ok(p[0].quote.includes('USD 25'),'Original source retained for validation');
  const input=extractionRequest(options[0],['monthly'],p).messages[1].content;
  assert.match(input,/Table column: Basic plan; Monthly cost \| USD 15/);
  assert.ok(!input.includes('USD 25'));
  assert.equal(rows.monthly.o1.value,15);
});

test('old filtered checkpoint is rebuilt from raw cached searches without providers',async t=>{
  const {PrivateUsage}=await import('../scripts/private-usage.js');
  const {privateResearch}=await import('../scripts/private-research.js');
  const {searchPlan}=await import('../public/lib/research-plan.js');
  const {digest,boundedResults}=await import('../src/cache.js');
  const {readStream}=await import('../public/lib/local-report.js');
  const fs=await import('node:fs'),os=await import('node:os'),path=await import('node:path');
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'df-scope-cache-'));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  const db=path.join(folder,'usage.sqlite'),ledger=new PrivateUsage(db);
  const options=validateOptions([{name:'Basic plan',url:'https://example.com/website'},{name:'Premium plan',url:'https://example.com/website'}]);
  const profile='service',interests={price:true};
  const oldKey=await digest(['evidence-checkpoint-v1',profile,options]);
  ledger.cache({op:'put',key:oldKey,value:{sources:[{id:'s1',optionId:'o1',category:'Provided website',title:'Basic plan',
    url:'https://example.com/basic',excerpt:'No usable value.',model:'Basic plan'}]}});
  for(const job of searchPlan(options,profile,interests).filter(j=>j.stage==='specifications')){
    const key=await digest(['basic-full-v2',job.query.toLowerCase(),job.domains]);
    ledger.cache({op:'put',key,value:{retrieved:now,results:boundedResults([{title:'Basic plan and Premium plan',url:'https://example.com/website',
      raw_content:'| Metric | Basic plan | Premium plan |\n|---|---|---|\n| Contract term | 12 months | 6 months |'}])}});
  }
  const config={DECISIONFLOW_FREE_ONLY:'1',TAVILY_API_KEY:'mock',CLOUDFLARE_ACCOUNT_ID:'1'.repeat(32),CLOUDFLARE_AI_TOKEN:'mock',DECISIONFLOW_USAGE_DB:db};
  const fail=()=>assert.fail('Replay cannot call a provider');
  const report=await readStream(await privateResearch(JSON.stringify({options,profile,interests,action:'replay',requestId:crypto.randomUUID()}),config,{call:fail,search:fail}),()=>{});
  assert.equal(report.rows.term.o1.value,12);assert.equal(report.rows.term.o2.value,6);
  assert.ok(ledger.cache({op:'get',key:oldKey}).value.sources.every(s=>Array.isArray(s.scopeSections)));
});
