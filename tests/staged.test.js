import test from 'node:test';
import assert from 'node:assert/strict';
import { stagedAnalysis, evidencePassages, extractionRequest, decodeStage, validatedFacts } from '../src/staged-analysis.js';
import { validateOptions } from '../public/lib/domain.js';
import { insightCandidates, selectInsights } from '../public/lib/insights.js';
import { costEstimate, defaultSettings, score } from '../public/lib/scoring.js';
import { aiBudget } from '../public/lib/ai-budget.js';

const source=(o,i,excerpt)=>({id:'s'+(i+1),optionId:o.id,title:o.name,url:'https://example.com/'+o.id,
  category:'Provided website',model:o.name,excerpt,retrieved:new Date().toISOString(),published:new Date().toISOString()});
const keys=['rent','commute','area','deposit','lease'];
const options=validateOptions([{name:'Elm Apartment'},{name:'Oak Apartment'},{name:'Pine Apartment'}]);
const sources=options.map((o,i)=>source(o,i,'Monthly rent: USD '+(1200+200*i)+'\nFloor area: '+(550+100*i)+' sq ft.\nLease term: 12 months'));
test('stages support three housing options and independently retry selection',async()=>{
  const cacheData=new Map(), cache=async({op,key,value})=>op==='get'?{value:cacheData.get(key)}:cacheData.set(key,value);
  const passages=evidencePassages(sources,options), calls=[];
  let fail=true;
  const ai={run:async(_,req,detail)=>{
    calls.push(detail.stage);
    if(detail.optionId) {
      const i=options.findIndex(o=>o.id===detail.optionId);
      const ps=passages.filter(p=>p.optionId===detail.optionId);
      return {response:{facts:[{key:'rent',value:1200+200*i,evidenceId:ps.find(x=>x.quote.startsWith('Monthly rent')).id},
        {key:'area',value:550+100*i,evidenceId:ps.find(x=>x.quote.startsWith('Floor area')).id},
        {key:'lease',value:12,evidenceId:ps.find(x=>x.quote.startsWith('Lease term')).id}],unknowns:['commute','deposit']}};
    }
    return fail?{response:'{   ',choices:[{finish_reason:'length'}]}:{response:{first:'area',second:'basics',third:'rent'}};
  }};
  const settings={interests:{price:true,priorityKeys:['rent','area']}};
  const a=await stagedAnalysis(sources,options,'housing',ai,cache,[],settings);
  assert.equal(a.facts.length,9);assert.equal(a.insightStatus.state,'program-generated');
  assert.equal(a.rows.commute.o1.value,null);
  assert.ok(selectInsights(insightCandidates({options,sources,rows:a.rows},settings.interests)).length);
  assert.deepEqual(calls,['Fact extraction','Fact extraction','Fact extraction','Insight selection']);
  fail=false;
  const b=await stagedAnalysis(sources,options,'housing',ai,cache,[],settings);
  assert.equal(b.analysisStatus.state,'cached');assert.equal(b.insightStatus.state,'completed');
  assert.equal(calls.length,5);
  const c=await stagedAnalysis(sources,options,'housing',null,cache,[],settings);
  assert.equal(c.insightStatus.state,'cached');assert.equal(calls.length,5);
  const r={...c,options,sources,profile:'housing',mode:'live',context:'budget-friendly'};
  const s=defaultSettings(r);s.months=12;
  assert.equal(costEstimate(r,s,'o2').total-costEstimate(r,s,'o1').total,2400);
  assert.ok(score(r,s).ranked.length===3);
});
test('strict stage schemas reject unknown references, truncation, copied input and unsupported facts',()=>{
  const scoped=evidencePassages(sources,options).filter(p=>p.optionId==='o1');
  const req=extractionRequest(options[0],keys,scoped);
  assert.throws(()=>decodeStage({response:'{ ',choices:[{finish_reason:'length'}]},req),/truncated/);
  assert.throws(()=>decodeStage({response:req.messages[1].content.slice(0,260)},req),/copied/);
  assert.throws(()=>decodeStage({response:'{invalid'},req),/invalid JSON/);
  assert.throws(()=>decodeStage({response:{facts:[{key:'rent',value:1,evidenceId:'wrong'}],unknowns:[]}},req),/schema/);
  assert.equal(validatedFacts({facts:[{key:'rent',value:0,evidenceId:scoped[0].id}],unknowns:[]},options[0],scoped,sources).length,0);
});
test('service comparisons use their own criteria and local calculations',async()=>{
  const opts=validateOptions([{name:'Basic service plan'},{name:'Plus service plan'}]);
  const src=opts.map((o,i)=>source(o,i,'Monthly cost: USD '+(20+10*i)+'\nUpfront cost: USD 10\nContract term: 12 months'));
  const a=await stagedAnalysis(src,opts,'service',null,null,[]);
  assert.equal(a.rows.monthly.o2.value,30);assert.equal(a.rows.price,undefined);
  const r={...a,options:opts,sources:src,profile:'service',mode:'live'};
  const s=defaultSettings(r);
  assert.equal(costEstimate(r,s,'o2').total,370);
  assert.ok(insightCandidates(r).every(c=>c.sourceIds.length));
  assert.equal(aiBudget(2).calls,4);assert.equal(aiBudget(4).calls,6);assert.equal(aiBudget(2,false).calls,3);
});
