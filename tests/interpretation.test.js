import test from 'node:test';
import assert from 'node:assert/strict';
import {aiFixture} from './ai-fixture.js';
import {makeCase,cases} from './report-cases.js';
import {decisionBrief} from '../public/lib/decision-brief.js';
import {comparedFacts,bindInterpretation,currentInterpretation,possibleLinks,interpretationChoices,bindChoice} from '../public/lib/interpretation.js';
import {experienceThemes,accountsDiffer} from '../public/lib/experiences.js';
import {scenario} from '../public/lib/scenario.js';
import {score} from '../public/lib/scoring.js';
import {readValue} from '../public/lib/evidence.js';
import {aiBudgetSlots,maxRequestBytes} from '../public/lib/ai-budget.js';
import {validReport,save,saved} from '../public/lib/storage.js';
const text=b=>[b.title,...b.lines.map(l=>l.text),b.next].join(' ');
const calls=(capture,reply)=>({run:async(model,request,stage)=>{
  assert.equal(model,'@cf/meta/llama-3.1-8b-instruct-fp8-fast');
  assert.ok(Buffer.byteLength(JSON.stringify(request))<=maxRequestBytes);
  capture.push(stage.stage);
  return stage.stage==='Grounded interpretation'?reply(request):aiFixture(request);
}});
const rating={primary:'playback',secondary:'endurance',relation:'check_rating',beneficiary:'o2',use:'downloaded_video'};
const choose=(input,link)=>{
  const choice=JSON.parse(input.messages[1].content).plans.find(p=>Object.entries(link).every(([k,v])=>p[k]===v));
  assert.ok(choice);
  return {response:{selection:choice.id}};
};

test('bounded interpretation links differences to practical use, costs and citations without a new slot',async()=>{
  const stages=[];
  const {r,s}=await makeCase('phone',{ai:calls(stages,request=>{
    assert.equal(request.max_tokens,128);
    const compact=request.messages[1].content;
    assert.doesNotMatch(compact,/Pixel|price in stock|private-phrase|https:|billing|battery drained/);
    const evidence=JSON.parse(compact).evidence;
    assert.deepEqual(evidence.find(f=>f.id==='price').values.map(v=>v.value),[400,500]);
    return choose(request,rating);
  })});
  assert.deepEqual(stages,['Grounded interpretation']);
  assert.ok(r.analysisStatus.extraction.every(s=>s.state==='local'));
  assert.deepEqual(aiBudgetSlots(['o1','o2']).map(s=>s.estimate),[104,133,133,106]);
  assert.equal(r.interpretationStatus.state,'completed');
  assert.deepEqual(r.interpretation.link,rating);
  assert.ok(r.interpretation.proof.every(p=>p.values.length===2));
  const before=structuredClone(r),fit=score(r,s),brief=decisionBrief(r,s);
  assert.ok(brief.ai);
  assert.match(text(brief),/8 hours more offline video.*1 hour longer.*200 nits/);
  assert.match(text(brief),/\$100 more.*\$2\.08/);
  assert.match(text(brief),/Megapixels alone/);
  const runtime=brief.lines.find(l=>l.text.includes('matched test'));
  assert.deepEqual(new Set(runtime.refs),new Set(['s1','s3','s4','s5']));
  assert.deepEqual(new Set(brief.lines[0].refs),new Set(['s1','s2','s3','s4','s5','s6']));
  assert.deepEqual(r,before);
  assert.deepEqual(score(r,s),fit);
  assert.ok(fit.ranked.every(o=>o.score===null));
});

test('a valid alternative model link can change the spending explanation without changing evidence or scores',async()=>{
  const alternative={...rating,secondary:'smoothness',relation:'combined_benefit'};
  const {r,s}=await makeCase('phone',{ai:calls([],req=>choose(req,alternative))});
  const local={...r,interpretation:undefined};
  const before=structuredClone({r,s});
  const link=decisionBrief(r,s);
  assert.ok(link.ai);
  assert.match(text(link),/60 Hz.*120 Hz.*scrolling.*supported apps/);
  assert.match(text(link),/\$100 more.*\$2\.08.*1 hour longer.*200 nits/);
  assert.match(text(link),/Both advantages matter if .*charging stop and you value smoother scrolling/);
  assert.match(text(decisionBrief(local,s)),/Consider Pixel 31 if .*charging stop or you value smoother scrolling/);
  assert.deepEqual(score(r,s),score(local,s));
  assert.deepEqual({r,s},before);
});

test('reject incorrect relationships even when every field occurs in the enum, reject extra prose and fall back',async()=>{
  const invalid=[
    {response:{...rating,beneficiary:'o1'}},{response:{...rating,secondary:'grams'}},
    {response:{...rating,relation:'tradeoff'}},{response:{...rating,use:'daily_carry'}},
    {response:{...rating,secondary:'playback'}},{response:{...rating,price:1}},{response:{...rating,source:'s700'}},
    {response:{...rating,advice:'Buy it, guaranteed',text:'Fabricated 1000 MP and USD 1'}},
    {response:{selection:'P1',price:1}},{response:{selection:'P1',advice:'Fabricated'}},
    {response:{selection:'P999999'}},{response:{selection:'P1'},finish_reason:'length'},{response:'{broken'},null
  ];
  for(const item of invalid){
    const log=[];
    const {r,s}=await makeCase('phone',{ai:calls(log,()=>{
      if(!item)throw Error('timeout with untrusted text');return item;
    })});
    assert.deepEqual(log,['Grounded interpretation']);
    assert.equal(r.interpretation,undefined);
    assert.equal(r.interpretationStatus.state,'failed');
    const brief=decisionBrief(r,s);
    assert.ok(!brief.ai);
    assert.match(text(brief),/\$2\.08.*200 nits/);
    assert.doesNotMatch(JSON.stringify(r),/guaranteed|Fabricated|untrusted text|s700/);
  }
});

test('each menu entry binds one legal relationship and a deliberate deferral stays local',async()=>{
  const {r,s}=await makeCase('phone',{ai:calls([],()=>({response:{selection:'local'}}))});
  const facts=comparedFacts(r);
  for(const {id,link} of interpretationChoices(facts)){
    assert.deepEqual(bindChoice(facts,{},id),bindInterpretation(facts,link));
    assert.ok(possibleLinks(facts).some(l=>JSON.stringify(l)===JSON.stringify(link)));
  }
  assert.equal(r.interpretationStatus.state,'deferred');
  assert.equal(r.interpretation,undefined);
  assert.equal(decisionBrief(r,s).ai,false);
  assert.deepEqual(decisionBrief(r,s),decisionBrief({...r,interpretationStatus:undefined},s));
  const malicious=await makeCase('phone',{ai:calls([],()=>{throw Error('AI returned untrusted text with private-phrase');})});
  assert.equal(malicious.r.interpretationStatus.reason,'AI request or processing failed.');
  assert.doesNotMatch(JSON.stringify(malicious.r),/untrusted text|private-phrase/);
});

test('proof expires on attribution, market, conflict, terms, values, disabled priorities or incompatible test methods',async()=>{
  const original=await makeCase('phone');
  const {r,s}=original;
  assert.equal(r.interpretation.link.relation,'premium');
  const links=possibleLinks(comparedFacts(r,s));
  assert.ok(links.some(l=>l.relation==='combined_benefit')&&links.some(l=>l.relation==='lower_cost'));
  assert.equal(bindInterpretation(comparedFacts(r,s),{...rating,advice:'invalid'}),null);
  for(const modify of [
    a=>a.interpretation.proof[0].values[0].sourceId='s99',
    a=>a.rows.price.o2.status='Conflict',
    a=>a.rows.price.o2.priceBasis='incompatible',
    a=>a.rows.playback.o1.claims[0].optionId='o2',
    a=>a.rows.playback.o1.value=20,
    a=>a.sources.find(x=>x.id===a.rows.playback.o1.claims[0].sourceId).url='https://support.google.com/en-ca/wrong',
    a=>a.sources.find(x=>x.id===a.rows.price.o1.claims[0].sourceId).published='2013-01-01',
    a=>a.sources.find(x=>x.id===a.rows.playback.o1.claims[0].sourceId).model='Pixel 30 Pro',
    (a,b)=>b.weights.playback=0,(a,b)=>{b.weights.grams=5;b.weights.playback=1;},
    (a,b)=>b.assumedPrices.o2=900,(a,b)=>b.adjustments.o2=-50
  ]){
    const {r:a,s:b}=structuredClone(original);
    modify(a,b);
    assert.ok(!currentInterpretation(a,b,score(a,b)),String(modify));
  }
  const testReport=await makeCase('phone',{ai:calls([],req=>choose(req,rating))});
  testReport.r.pairedTests[0][1].method='different brightness';
  assert.equal(currentInterpretation(testReport.r,testReport.s,score(testReport.r,testReport.s)),null);
  assert.ok(!comparedFacts(testReport.r,testReport.s).some(f=>f.id==='endurance'));
});

test('reopen, private decisions, budget failures, assumptions and deal-breakers never reuse a conflicting recommendation',async()=>{
  const {r,s}=await makeCase('phone');
  const data=new Map(),store={length:1,key:()=>[...data.keys()][0],getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
  save(r,s,store);
  const [{report,settings}]=saved(store);
  assert.ok(decisionBrief(report,settings).ai);
  settings.budget=450;
  assert.match(text(decisionBrief(report,settings)),/Pixel 31 is ruled out/);
  assert.doesNotMatch(text(decisionBrief(report,settings)),/Pay the difference|leads on/);
  settings.budget=null;report.requirements='Must fit';
  assert.match(text(decisionBrief(report,settings)),/unconfirmed/);
  settings.checks={o1:true,o2:false};
  assert.equal(decisionBrief(report,settings).ai,undefined);
  settings.checks.o1=false;assert.equal(decisionBrief(report,settings).title,'No option meets your limits');
  report.highStakes=true;
  assert.match(text(decisionBrief(report,settings)),/qualified professional/);
  assert.doesNotMatch(text(decisionBrief(report,settings)),/Pixel|pay|purchase/i);
});

test('cached links are revalidated and invalid cache entries cannot trigger another call',async()=>{
  const buckets=new Map();
  const cache=async({op,key,value})=>op==='get'?{value:buckets.get(key)}:buckets.set(key,value);
  const {r}=await makeCase('phone',{cache});
  assert.ok(r.interpretation);
  const log=[];
  const {r:second}=await makeCase('phone',{cache,ai:calls(log,()=>assert.fail('Unexpected model request'))});
  assert.equal(second.interpretationStatus.state,'cached');
  assert.deepEqual(log,[]);
  const savedLink=[...buckets.values()].find(x=>x.selection);
  savedLink.selection='P999999';
  const {r:third}=await makeCase('phone',{cache,ai:calls(log,()=>assert.fail('Unexpected retry'))});
  assert.equal(third.interpretation,undefined);
  assert.equal(third.interpretationStatus.state,'failed');
  assert.deepEqual(log,[]);
});

test('same stored evidence leads to different checks for purchase, study, editing, exercise and housing goals',async()=>{
  const get=async(id,context,overrides)=>{
    const {r,s}=await makeCase(id,{context,overrides});
    assert.ok(validReport(r));return {r,s,b:decisionBrief(r,s)};
  };
  for(const [id,first,second,expectA,expectB] of [
    ['laptop','college classes and required software','professional video editing',/0\.6 kg less.*required app/,/60 seconds sooner.*10 minutes.*codec/],
    ['headphones','long study sessions','running workout',/4 hours more listening time.*pressure/,/fit during movement.*running.*slipped.*sweat/i],
    ['housing','student commute and quiet study','remote work internet',/commute.*noise.*campus/i,/connected workspace.*video call/]
  ]){
    const a=await get(id,first),b=await get(id,second);
    assert.deepEqual(a.r.sources,b.r.sources);
    assert.deepEqual(a.r.rows,b.r.rows);
    assert.match(text(a.b),expectA);
    assert.match(text(b.b),expectB);
    if(id==='headphones')assert.doesNotMatch(text(b.b),/study session/);
  }
  const buy=await get('phone',undefined,{situation:'buy'}),upgrade=await get('phone',undefined,{situation:'upgrade'});
  assert.deepEqual(buy.r.rows,upgrade.r.rows);
  assert.match(text(buy.b),/\$100 more.*charging stop.*smoother scrolling.*16 g lighter/);
  assert.match(text(upgrade.b),/keeping.*repair.*trade-in/);
  assert.doesNotMatch(text(upgrade.b),/Pay the difference/);
});

test('a matched test, observations and opposing reports have distinct roles, with no automatic rating',async()=>{
  const {r,s}=await makeCase('phone');
  const battery=experienceThemes(r).find(t=>t.topic==='Battery life');
  assert.equal(battery.tests.length,1);
  assert.ok(accountsDiffer(battery.items.filter(x=>x.optionId==='o2')));
  assert.ok(!accountsDiffer(battery.items.filter(x=>x.optionId==='o1')));
  assert.ok(!accountsDiffer([{topic:'Comfort and fit',quote:'I was not comfortable'},{topic:'Comfort and fit',quote:'It pinched'}]));
  assert.ok(!accountsDiffer([{topic:'Comfort and fit',quote:'It was quiet'},{topic:'Comfort and fit',quote:'It pinched'}]));
  assert.ok(Object.values(s.customPriorities).every(p=>!Object.keys(p.ratings).length));
  const [key,p]=Object.entries(s.customPriorities).find(([,p])=>p.label==='Camera flexibility');
  s.weights[key]=5;p.ratings={o1:{value:5,sourceId:'assumption'},o2:{value:2,sourceId:'assumption'}};
  assert.match(text(decisionBrief(r,s)),/Your ratings favor Pixel 30.*your judgment/);
  assert.equal(readValue('listening','Listening time: Up to 9 hours with active noise cancellation off'),null);
  assert.equal(readValue('listening','Listening time: Up to 9 hours with ANC on'),9);
});

test('term and usage crossovers react to the scenario, with missing values and mismatched offers protected',async()=>{
  const {r,s}=await makeCase('transport');
  assert.match(text(decisionBrief(r,s)),/\$2,520 more.*22 one-way trips.*8 trips a month/);
  s.tripsPerMonth=44;
  assert.match(text(decisionBrief(r,s)),/Uber rides costs \$3,960 more.*44 trips a month/);
  s.months=24;
  assert.match(scenario(r,s).change,/18\.67 one-way trips/);
  delete s.scenarioPerTrip.o1;
  assert.ok(!scenario(r,s).complete);
  assert.doesNotMatch(text(decisionBrief(r,s)),/cross at|costs less/);
  const plan=await makeCase('service');
  assert.match(text(decisionBrief(plan.r,plan.s)),/11 months.*\$20 more.*10 months/);
  plan.s.months=2;
  assert.match(text(decisionBrief(plan.r,plan.s)),/shorter than a listed commitment/);
  const mixed=await makeCase('mixed');
  assert.match(text(decisionBrief(mixed.r,mixed.s)),/same outcome.*18\.75 months.*small project/);
  const phone=await makeCase('phone',{mutate:docs=>{docs[1][1].raw_content=docs[1][1].raw_content.replace('128 GB','256 GB');}});
  phone.s.compareTotals=true;phone.s.weights.total=5;phone.s.comparable.price=true;
  assert.ok(!scenario(phone.r,phone.s).compatible);
  assert.ok(!score(phone.r,phone.s).comparable.includes('total'));
  assert.doesNotMatch(text(decisionBrief(phone.r,phone.s)),/\$100 more|\$2\.08|saves \$/);
});

test('the practical alternative follows the user goal and is withheld for unresolved limits',async()=>{
  for(const [id,context,rx] of [
    ['laptop','college classes and required software',/lighter option only if it runs your required software/],
    ['laptop','professional video editing',/frequent exports.*edit occasionally.*lighter/],
    ['headphones','long study sessions',/shorter rating of 6 hours.*38 g less.*headband stays comfortable/],
    ['housing','remote work internet',/connected workspace.*cash at move-in.*nonrefundable/],
    ['service','team software integration',/option to switch sooner.*seats and integrations/]
  ]){
    const {r,s}=await makeCase(id,{context,ai:null});
    assert.match(text(decisionBrief(r,s)),rx);
    if(id==='laptop'||id==='headphones')
      assert.doesNotMatch(text(decisionBrief(r,{...s,budget:100})),/at equal prices|try the lighter|shortlist the lighter/i);
  }
});

test('unknown, missing prices, stale sources, conflicts, offline inference and fallbacks retain meaningful checks',async()=>{
  for(const id of cases){
    const {r,s}=await makeCase(id,{ai:null});
    const brief=decisionBrief(r,s);
    assert.ok(brief.next&&brief.title&&!brief.ai);
    assert.ok(brief.lines.flatMap(l=>l.refs).every(id=>r.sources.some(src=>src.id===id)));
  }
  const blank=await makeCase('phone',{mutate:docs=>docs.fill([])});
  assert.ok(!blank.r.interpretation);
  assert.match(text(decisionBrief(blank.r,blank.s)),/matching prices.*current, in-stock/);
  assert.equal(score(blank.r,blank.s).coverage,0);
  const conflict=await makeCase('phone',{mutate:docs=>{
    docs[1][0].raw_content+='\nVideo playback: Up to 42 hours';
  }});
  assert.equal(conflict.r.rows.playback.o2.status,'Conflict');
  assert.match(text(decisionBrief(conflict.r,conflict.s)),/Sources disagree on video playback/);
  assert.ok(!comparedFacts(conflict.r,conflict.s).some(f=>f.id==='playback'));
});

test('reopened costs still need the exact offer, dated terms and correct model on each side',async()=>{
  for(const id of ['phone','service','housing']){
    const {r,s}=await makeCase(id);
    assert.ok(scenario(r,s).text);
    const key={phone:'price',service:'monthly',housing:'rent'}[id];
    const src=r.sources.find(x=>x.id===r.rows[key].o2.claims[0].sourceId);
    const date=src.published;
    src.published='2025-01-01';
    assert.ok(!scenario(r,s).text);
    src.published=date;
    src.model=r.options[0].name;
    assert.ok(!scenario(r,s).text);
    src.model=r.options[1].name;
    assert.ok(scenario(r,s).text);
    if(id==='phone'){
      r.rows.price.o1.priceBasis=r.rows.price.o2.priceBasis='invented but identical';
      assert.ok(!scenario(r,s).text);
    }
  }
  const {r,s}=await makeCase('housing',{context:'commute to work'});
  s.weights.commute=5;
  assert.doesNotMatch(text(decisionBrief(r,s)),/campus|in refundable cash/);
});

test('a fully measured service comparison changes with explicit weights and stops at an unmet limit',async()=>{
  const {r,s}=await makeCase('service',{ai:null});
  assert.equal(Object.values(r.rows).flatMap(Object.values).filter(c=>Number.isFinite(c.value)).length,6);
  const original=structuredClone(r);
  // Select all three measured criteria, without pretending to rate integrations.
  s.weights={monthly:5,upfront:2,term:3};
  assert.equal(score(r,s).coverage,1);
  assert.equal(decisionBrief(r,s).title,'Elm plan');
  s.weights={total:5};s.compareTotals=true;
  assert.equal(decisionBrief(r,s).title,'Oak plan');
  s.limits={term:{operator:'max',value:2}};
  assert.match(text(decisionBrief(r,s)),/Oak plan is ruled out/);
  s.budget=20;
  assert.equal(decisionBrief(r,s).title,'No option meets your limits');
  assert.deepEqual(r,original);
});

test('sparse reports keep practical checks visible without suggesting a winner',async()=>{
  for(const [id,pattern] of [['phone',/charging stop/],['housing',/time the commute/],
      ['transport',/quiet month.*busy month/],['laptop',/prices of configurations.*software/]]){
    const {r,s}=await makeCase(id,{mutate:docs=>docs.fill([]),ai:null});
    if(id==='laptop')s.limits={ssd:{operator:'min',value:512}};
    if(id==='transport')delete s.scenarioPerTrip.o2;
    assert.match(text(decisionBrief(r,s)),pattern);
    assert.equal(score(r,s).definitive,false);
    assert.ok(!decisionBrief(r,s).ai);
  }
});
