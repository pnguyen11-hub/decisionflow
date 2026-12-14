import test from 'node:test';
import assert from 'node:assert/strict';
import {decisionPlan} from '../public/lib/decision-plan.js';
import {defaultSettings,restoreSettings,score,valueFor} from '../public/lib/scoring.js';
import {removePriority} from '../public/lib/criteria.js';
import {guidance} from '../public/lib/guidance.js';
import {archive,sample} from '../public/lib/demo.js';
import {save,saved} from '../public/lib/storage.js';
import {profileFor} from '../public/lib/domain.js';

const input=(names,context,extra={})=>({options:names.map(name=>({name})),profile:profileFor(names),context,...extra});
const labels=p=>p.factors.filter(f=>f.weight>=3).map(f=>f.label);
const pairs=[
  [['Pixel 9','Galaxy S24'],'Buying for everyday use','Charging time','Upgrade for outdoor photos','Outdoor brightness'],
  [['MacBook Air','ThinkPad T14'],'College coursework','Weight','Demanding video editing','Sustained export performance'],
  [['AirPods Pro','Galaxy Buds'],'Studying in a library','Noise cancellation','Running and exercise','Secure fit during movement'],
  [['Elm Apartment','Oak Apartment'],'Student near campus','One-way commute','Remote work','Internet for work'],
  [['Buying a car','Uber'],'Daily commute','Dependable arrival','Occasional trips','Flexibility and convenience'],
  [['Basic subscription','Team subscription'],'Team software','Plan limits','Easy software for beginners','Ease of use'],
  [['Laptop','Online course subscription'],'Learning a skill','Learning effort','Flexible schedule','Schedule flexibility']
];
for(const [names,a,x,b,y] of pairs)test(names.join(' vs ')+' adapts to different uses',()=>{
  const [p,q]=[a,b].map(goal=>decisionPlan(input(names,goal)));
  assert.ok(labels(p).includes(x)&&!labels(p).includes(y));
  assert.ok(labels(q).includes(y)&&!labels(q).includes(x));
  for(const plan of [p,q]){
    assert.ok(plan.factors.every(f=>f.evidence&&['measurable','qualitative'].includes(f.kind)));
    assert.ok(Object.keys(plan.customPriorities).length<=5);
    assert.equal(new Set(plan.factors.map(f=>f.id)).size,plan.factors.length);
  }
});
test('same phone goals adapt to ownership without inventing costs or requirements',()=>{
  const r=input(['Pixel 9','Pixel 10'],'Everyday use');
  const buyer=decisionPlan({...r,situation:'buy'});
  assert.ok(!buyer.weights.performance&&!buyer.checks.length);
  for(const situation of ['keep','upgrade']){
    const p=decisionPlan({...r,situation});
    assert.ok(p.checks.some(c=>c.label.includes('keeping')));
    assert.ok(labels(p).includes('Remaining software support'));
    assert.equal(p.checks[0].value,undefined);
  }
  assert.equal(decisionPlan({...r,context:'Keep costs low'}).situation,'');
  assert.equal(r.requirements,undefined);
});
test('slider overrides follow topic names and excluded goals stay off',()=>{
  const r=input(['AirPods','Galaxy Buds'],'Studying');
  const edits={'topic:Noise cancellation':5,'topic:Secure fit during movement':0};
  const weight=context=>decisionPlan({...r,context},edits).weights['custom-1'];
  assert.equal(weight('Study'),5);
  assert.equal(weight('Running'),0);
  assert.equal(weight('Study'),5);
  assert.ok(!labels(decisionPlan({...r,context:'Performance, skip noise cancellation'})).includes('Noise cancellation'));
});
test('constraints guide the plan without being converted to new limits',()=>{
  const r=input(['MacBook','ThinkPad'],'College',{decisionLimits:{budget:1200,limits:{ssd:{operator:'min',value:512}}}});
  const original=structuredClone(r),p=decisionPlan(r);
  assert.equal(p.weights.price,5);
  assert.equal(p.weights.ssd,5);
  assert.deepEqual(r,original);
  const audio=input(['AirPods','Galaxy Buds'],'Music, study, exercise, calls and bluetooth',{requirements:'Bluetooth connectivity'});
  assert.ok(labels(decisionPlan(audio)).includes('Connectivity'));
});
test('cost components and related battery topics cannot receive multiple group weights',()=>{
  const p=decisionPlan(input(['Used car','Uber'],'Occasional trips'));
  assert.equal(p.weights.total,5);
  assert.equal(p.weights.trip,0);
  assert.ok(p.checks.some(c=>c.label==='Trip frequency'));
  assert.ok(!decisionPlan(input(['City bus','Uber'],'Daily commute')).checks.some(c=>c.label.includes('Ownership')));
  const r={...archive(),context:'Everyday use'};
  const {weights,customPriorities}=decisionPlan(r);
  const s={...defaultSettings(r),weights,customPriorities};
  const battery=score(r,s).groups.filter(g=>g.id==='battery');
  assert.equal(battery.length,1);
  assert.equal(battery[0].weight,3);
  assert.ok(!score(r,{...s,budget:400}).definitive);
  assert.deepEqual(guidance({...r,highStakes:true},s),[]);
});
test('saved reports keep Phase 1 guidance and missing facts never earn points',()=>{
  for(const r of [archive(),sample()]){
    const snapshot=structuredClone(r),old=defaultSettings(r);
    const {weights,customPriorities,factors,checks}=decisionPlan(r);
    assert.deepEqual(r,snapshot);
    assert.deepEqual(guidance(r,restoreSettings(r,old)),guidance(r,old));
    const s={...old,weights,customPriorities};
    for(const k of Object.keys(customPriorities)){
      assert.equal(valueFor(r,s,k,'o1'),null);
      assert.ok(!score(r,s).comparable.includes(k));
    }
    const store={length:1,key(){return this.id},getItem(){return this.data},setItem(k,v){this.id=k;this.data=v}};
    save({...r,decisionPlan:{factors,checks}},s,store);
    const [reopened]=saved(store);
    assert.deepEqual(reopened.settings.weights,weights);
    assert.deepEqual(reopened.report.decisionPlan.factors,factors);
    const key=Object.keys(customPriorities)[0];
    assert.ok(removePriority(s,key));
    assert.ok(!restoreSettings(r,s).customPriorities[key]);
  }
});
