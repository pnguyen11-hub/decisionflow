// Synthetic sources only. No network, archived user input or model needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {makeCase} from './report-cases.js';
import {addPriority,removePriority} from '../public/lib/criteria.js';
import {decisionEvidence} from '../public/lib/decision-evidence.js';
import {decisionBrief} from '../public/lib/decision-brief.js';
import {disagreementAdvice,experienceThemes} from '../public/lib/experiences.js';
import {score,valueFor,restoreSettings} from '../public/lib/scoring.js';

const topicKey=(r,s,topic)=>decisionEvidence(r,s).find(f=>f.topic===topic).key;
const parts=(result,id)=>result.ranked.find(o=>o.id===id).parts.flatMap(p=>p.measurements);
const summary=(r,s)=>decisionBrief(r,s).lines.map(l=>l.text).join(' ');
const changeSpec=replace=>makeCase('phone',{mutate:d=>{d[1][0].raw_content=replace(d[1][0].raw_content);}});

test('matched measures keep their units, citations and group caps without creating ratings or forcing a winner',async()=>{
  const {r,s}=await makeCase('phone');
  const saved=structuredClone({r,s});
  const hz=topicKey(r,s,'smoothness'),hours=topicKey(r,s,'endurance');
  const basic=Object.values(r.rows).flatMap(Object.values);
  assert.equal(basic.length,14);
  assert.ok(basic.every(c=>Number.isFinite(c.value)&&c.status!=='Conflict'));
  const before=score({...r,decisionPlan:undefined},s),after=score(r,s);
  assert.equal(Math.round(before.coverage*100),53);
  assert.equal(after.coverage,(5+1+2+3+5*(10/13))/20);
  assert.equal(Math.round(after.coverage*100),74);
  const groups=x=>x.groups.map(g=>[g.id,g.weight,g.keys]);
  assert.deepEqual(groups(after),groups(before));
  assert.equal(after.groups.find(g=>g.id==='battery').coverage,10/13);
  assert.deepEqual(after.missing,[topicKey(r,s,'charging'),topicKey(r,s,'camera')]);
  assert.deepEqual(after.criticalMissing,[topicKey(r,s,'camera')]);
  assert.ok(!after.definitive&&after.ranked.every(o=>o.score===null));
  for(const [k,unit,values,ids] of [[hz,'Hz',[60,120],['s1','s5']],[hours,'hours',[11,12],['s3','s4']]]){
    assert.equal(after.measured[k].unit,unit);
    for(const [i,o] of r.options.entries()){
      const entries=parts(after,o.id).filter(m=>m.key===k);
      assert.equal(entries.length,1);
      assert.equal(entries[0].value,values[i]);
      assert.equal(entries[0].best,values[1]);
      assert.deepEqual(entries[0].sourceIds,[ids[i]]);
      assert.equal(valueFor(r,s,k,o.id),values[i]);
    }
    assert.deepEqual(s.customPriorities[k].ratings,{});
  }
  assert.deepEqual(score(r,restoreSettings(r,s)),after);
  assert.doesNotMatch(summary(r,s),/Your ratings favor/);
  assert.deepEqual({r,s},saved);
});

test('a rating, an explicit 1–5 limit or a recreated personal priority never borrows physical units',async()=>{
  const {r,s}=await makeCase('phone');
  const k=topicKey(r,s,'smoothness'),p=s.customPriorities[k];
  s.limits[k]={operator:'min',value:4};
  assert.equal(valueFor(r,s,k,'o1'),null);
  assert.ok(score(r,s).ranked.every(o=>o.state==='Requirement unchecked'));
  p.ratings.o1={value:5,sourceId:'assumption'};
  assert.equal(score(r,s).ranked.find(o=>o.id==='o2').state,'Requirement unchecked');
  assert.ok(!score(r,s).definitive);
  delete s.limits[k];
  assert.ok(score(r,s).missing.includes(k));
  assert.equal(valueFor(r,s,k,'o2'),null);
  p.ratings.o2={value:3,sourceId:'s1'};
  assert.ok(score(r,s).missing.includes(k),'a source for the other option is invalid');
  p.ratings.o2.sourceId='assumption';
  s.limits[k]={operator:'min',value:4};
  assert.equal(score(r,s).ranked.find(o=>o.id==='o2').state,'Requirement unmet');
  delete s.limits[k];
  assert.equal(valueFor(r,s,k,'o1'),5);
  assert.equal(parts(score(r,s),'o2').find(m=>m.key===k).value,3);
  assert.ok(!score(r,s).measured[k]);
  p.ratings={o1:{sourceId:'assumption'}};
  assert.ok(score(r,s).missing.includes(k));
  p.ratings={};
  assert.equal(valueFor(r,s,k,'o1'),60);
  assert.ok(removePriority(s,k));
  assert.equal(addPriority(s,p.label,p.group),k);
  assert.ok(score(r,restoreSettings(r,s)).missing.includes(k));
});

test('only native rates with consistent citations count, and a small difference is a tie in both score and text',async()=>{
  for(const replace of [
    t=>t.replace('120 Hz','up to 120 Hz'),t=>t.replace('Native refresh rate','Maximum refresh rate'),
    t=>t.replace('Native refresh rate: 120 Hz',''),t=>t+'\nNative refresh rate: 90 Hz'
  ]){
    const {r,s}=await changeSpec(replace);
    assert.ok(score(r,s).missing.includes(topicKey(r,s,'smoothness')),String(replace));
    assert.doesNotMatch(summary(r,s),/higher rate|120 Hz/);
  }
  const {r,s}=await changeSpec(t=>t.replace('120 Hz','62 Hz'));
  const hz=topicKey(r,s,'smoothness'),a=parts(score(r,s),'o1').find(m=>m.key===hz);
  assert.ok(a.withinThreshold&&a.fit===100);
  assert.doesNotMatch(summary(r,s),/higher rate|62 Hz/);
  for(const mutate of [
    x=>x.sources.find(f=>f.id==='s5').url='https://support.google.com/en-ca/spec',
    x=>x.sources.find(f=>f.id==='s5').model='Pixel 31 Pro',
    x=>x.sources.find(f=>f.id==='s5').excerpt='unrelated text',
    x=>x.sources.push({...x.sources[0]}),
    x=>x.decisionPlan.factors.find(f=>f.key===hz).group='personal',
    x=>x.highStakes=true,x=>x.mode='documents'
  ]){
    const x=structuredClone(r);mutate(x);
    assert.ok(score(x,s).missing.includes(hz),String(mutate));
  }
});

test('a mismatched method, quote, publisher, result or brightness cannot supply tested runtime',async()=>{
  const {r,s}=await makeCase('phone');
  const k=topicKey(r,s,'endurance');
  for(const change of [{method:'other workload'},{quote:'not in this passage'},{publisher:'other.example'},
    {sample:'aggregate'},{value:50},{unit:'minutes'},{optionId:'o1'},{sourceId:'s6'}]){
    const x=structuredClone(r);
    Object.assign(x.pairedTests[0][1],change);
    assert.ok(score(x,s).missing.includes(k),JSON.stringify(change));
  }
  const weak=await makeCase('phone',{mutate:d=>{
    d[0][2].raw_content=d[0][2].raw_content.replace('200 nits','automatic brightness');
  }});
  assert.ok(score(weak.r,weak.s).missing.includes(k));
});

test('time to charge needs one matched interval and charger, with shorter time preferred',async()=>{
  const run=method=>makeCase('phone',{mutate:d=>{
    d[0][2].raw_content=d[0][2].raw_content.replace('mixed use web browsing loop at 200 nits on Wi-Fi',method)
      .replace('Battery rundown test v2 | 12 hours | 11 hours','Charging time test v2 | 12 minutes | 16 minutes');
  }});
  const {r,s}=await run('10% to 80% with 20 W charger');
  const k=topicKey(r,s,'charging'),fit=score(r,s);
  assert.equal(fit.measured[k].direction,-1);
  assert.equal(parts(fit,'o1').find(m=>m.key===k).best,12);
  assert.equal(parts(fit,'o2').find(m=>m.key===k).fit,100);
  for(const method of ['80% with 20 W charger','80% to 10% at 20 W','0% to 105% with 20 W charger',
    '10% to 80% at 0 W','10% to 80% with 20 W or 40 W adapters']){
    const bad=await run(method);
    assert.ok(score(bad.r,bad.s).missing.includes(k),method);
  }
});

test('sustained export performance needs repeated work and cannot reuse the general performance test',async()=>{
  const run=method=>makeCase('laptop',{context:'professional video editing',mutate:d=>{
    d[0][1].raw_content=d[0][1].raw_content.replace('same project',method);
  }});
  const {r,s}=await run('repeated exports of the same project');
  const k=topicKey(r,s,'export'),fit=score(r,s);
  assert.ok(fit.comparable.includes('performance')&&fit.missing.includes(k));
  assert.match(summary(r,s),/60 seconds sooner.*10 minutes.*0\.6 kg less/);
  s.weights.performance=0;
  const measured=score(r,s);
  assert.equal(measured.measured[k].unit,'seconds');
  assert.equal(parts(measured,'o1').find(m=>m.key===k).best,90);
  assert.ok(!measured.comparable.includes('performance'));
  const single=await run('same project');
  single.s.weights.performance=0;
  assert.ok(score(single.r,single.s).missing.includes(k));
});

test('the brief responds to a changed price, disabled priorities, a reversed result and a hard budget',async()=>{
  const {r,s}=await makeCase('phone');
  const change=values=>({...s,weights:{...s.weights,...values}});
  const hz=topicKey(r,s,'smoothness');
  assert.doesNotMatch(summary(r,change({[hz]:0})),/120 Hz|smoother scrolling/);
  assert.doesNotMatch(summary(r,change({grams:0})),/16 g|lighter/);
  assert.doesNotMatch(summary(r,change({price:0})),/Consider Pixel 31|saves money/);
  const cheaper={...s,assumedPrices:{o2:350}};
  assert.match(summary(r,cheaper),/In your scenario.*Pixel 30 costs \$50 more.*advantage in weight/);
  assert.doesNotMatch(summary(r,cheaper),/Pixel 30 saves|\$100 more/);
  assert.doesNotMatch(summary(r,{...s,budget:450}),/Consider Pixel 31|higher rate/);
  const reversed=await makeCase('phone',{mutate:d=>{
    d[0][2].raw_content=d[0][2].raw_content.replace('12 hours | 11 hours','10 hours | 11 hours');
  }});
  const text=summary(reversed.r,reversed.s);
  assert.match(text,/Pixel 31 is rated.*Pixel 30 lasted 1 hour longer/);
  assert.doesNotMatch(text,/Consider Pixel 31 if the extra runtime/);
  const tied=await makeCase('phone',{mutate:d=>{
    d[0][2].raw_content=d[0][2].raw_content.replace('12 hours | 11 hours','11 hours | 11 hours');
  }});
  const tie=summary(tied.r,tied.s);
  assert.match(tie,/too small to count as an advantage.*60 Hz.*120 Hz.*advantage in native refresh rate/);
  assert.doesNotMatch(tie,/extra runtime|lasted .* longer/);
});

test('conflict advice gives a practical check for the same option and theme without a vote or a cause',async()=>{
  const {r}=await makeCase('phone');
  const accounts=experienceThemes(r).find(t=>t.topic==='Battery life').items.filter(f=>f.optionId==='o2');
  assert.equal(accounts.length,2);
  const advice=disagreementAdvice(accounts);
  assert.match(advice,/cannot tell you.*midday top-up.*screen time/);
  assert.doesNotMatch(advice,/most owners|because|consensus|average|guarantee/i);
  const item=quote=>({quote,optionId:'o1',topic:'Comfort and fit',kind:'Review observation'});
  const good=item('I found it comfortable.'),bad=item('The band pinched.');
  assert.match(disagreementAdvice([good,bad]),/pressure/);
  assert.equal(disagreementAdvice([item('I wouldn’t call it comfortable.'),bad]),'');
  assert.equal(disagreementAdvice([item("It isn't comfortable."),bad]),'');
  for(const other of [{...bad,optionId:'o2'},{...bad,topic:'Daily use'},{...bad,kind:'Independent test'},
    item('The band never pinched.'),item('It was comfortable but pinched.'),good]){
    assert.equal(disagreementAdvice([good,other]),'');
  }
});

test('equal offered capacities supersede a base storage difference in fit but never change base facts or hard limits',async()=>{
  const run=matched=>makeCase('phone',{context:'buying for storage and value',mutate:d=>{
    d[1][0].raw_content=d[1][0].raw_content.replace('Base storage: 128','Base storage: 256');
    d[1][1].raw_content=d[1][1].raw_content.replace('128 GB','256 GB');
    if(matched)d[0][1].raw_content=d[0][1].raw_content.replace('128 GB','256 GB');
  }});
  const {r,s}=await run(true),result=score(r,s);
  assert.deepEqual(r.options.map(o=>r.rows.capacity[o.id].value),[128,256]);
  assert.deepEqual(r.options.map(o=>valueFor(r,s,'capacity',o.id)),[256,256]);
  for(const [i,o] of r.options.entries()){
    const m=parts(result,o.id).find(m=>m.key==='capacity');
    assert.equal(m.fit,100);
    assert.deepEqual(m.sourceIds,[['s2','s6'][i]]);
  }
  assert.match(summary(r,s),/Base storage differs.*128 GB.*256 GB.*Both offers include 256 GB/);
  const changed=structuredClone(r);changed.rows.price.o1.claims[0].value=42;
  assert.ok(!score(changed,s).measured?.capacity);
  assert.ok(!score(r,{...s,assumedPrices:{o1:350}}).measured?.capacity);
  s.limits.capacity={operator:'min',value:256};
  assert.equal(score(r,s).ranked.find(o=>o.id==='o1').state,'Requirement unmet');
  const pair=await run(false);
  assert.ok(!score(pair.r,pair.s).comparable.includes('price'));
  assert.match(summary(pair.r,pair.s),/different or unconfirmed terms.*Base storage differs/);
  assert.doesNotMatch(summary(pair.r,pair.s),/costs \$100 more|Both offers include/);
});
