import test from 'node:test';
import assert from 'node:assert/strict';
import {guidance} from '../public/lib/guidance.js';
import {defaultSettings,score} from '../public/lib/scoring.js';
import {archive} from '../public/lib/demo.js';

function setup(){
  const r=archive();r.mode="live";const s=defaultSettings(r);
  s.weights.playback=5;
  return {r,s,text:()=>guidance(r,s).map(l=>l.text).join(' ')};
}
test('priority changes switch practical reasoning without changing evidence or scores',()=>{
  const {r,s,text}=setup(),before=structuredClone(r),result=score(r,s);
  assert.match(text(),/downloaded videos/);
  assert.deepEqual(r,before);
  assert.deepEqual(score(r,s),result);
  s.weights.playback=0;s.weights.streamed=5;
  assert.match(text(),/streaming away/);
  assert.doesNotMatch(text(),/downloaded videos|lighter device/);
});
test('missing prices, hypothetical costs and hard exclusions stay separate',()=>{
  const {r,s,text}=setup();
  assert.match(text(),/equal cost/);
  s.assumedPrices={o1:829,o2:929};s.months=48;
  assert.match(text(),/Your scenario.*\$100 more.*\$2.08.*Confirm equivalent/);
  s.comparable.price=true;
  assert.match(text(),/worth that/);
  s.budget=900;
  assert.match(text(),/ruled out/);
  assert.doesNotMatch(text(),/has the edge|worth that|downloaded videos/);
  s.budget=100;
  assert.match(text(),/another option/);
  assert.equal(r.rows.price.o1.value,null);
});
test('conflicts, invalid quotes and high stakes never support a preference',()=>{
  const {r,s,text}=setup();
  s.weights.streamed=0;
  r.rows.playback.o1.status='Conflict';
  assert.match(text(),/Sources disagree/);
  assert.doesNotMatch(text(),/downloaded videos/);
  r.rows.playback.o1.status='Strong';
  r.rows.playback.o1.claims.forEach(c=>c.quote='bogus');
  assert.doesNotMatch(text(),/downloaded videos/);
  r.highStakes=true;assert.equal(text(),'');
});
test('context requires a matching option and excerpt and never supplies a score',()=>{
  const {r,s,text}=setup();
  const n={optionId:'o1',sourceId:'s1',quote:'Cancellation fees apply.'};
  r.evidenceNotes=[n];s.weights.playback=0;s.weights.streamed=0;s.weights.grams=0;s.weights.capacity=0;
  assert.doesNotMatch(text(),/cancellation/i);
  r.sources[0].excerpt+=' '+n.quote;
  const before=score(r,s);
  assert.match(text(),/cancellation/i);
  assert.deepEqual(score(r,s),before);
  n.optionId='o2';assert.doesNotMatch(text(),/cancellation/i);
});
test('transport cost crossover uses the chosen horizon, never scores unconfirmed totals',()=>{
  const options=[{id:'o1',name:'Buying a car'},{id:'o2',name:'Uber'}];
  const r={profile:'transport',mode:'live',options,sources:[],rows:Object.fromEntries(
    ['upfront','monthly','trip','commute'].map(k=>[k,{o1:{value:null},o2:{value:null}}]))};
  const s={...defaultSettings(r),scenarioUpfront:{o1:3600,o2:0},scenarioMonthly:{o1:100,o2:0},
    scenarioPerTrip:{o1:0,o2:10},tripsPerMonth:30};
  const text=()=>guidance(r,s).map(l=>l.text).join(' ');
  assert.match(text(),/40 trips per month.*Below that, Uber costs less/);
  assert.match(text(),/\$30/);
  s.months=36;
  assert.match(text(),/20 trips per month.*Above it, Buying a car costs less/);
  assert.ok(!score(r,s).comparable.includes('total'));
  delete s.scenarioMonthly.o1;
  assert.doesNotMatch(text(),/costs cross/);
});
