// Invented classroom fixtures. Even recognizable publisher domains below
// stand for mock documents. No claim about a real model or price is made.
import {validateOptions,profileFor} from '../public/lib/domain.js';
import {researchInterests,planInterests} from '../public/lib/research-plan.js';
import {decisionPlan} from '../public/lib/decision-plan.js';
import {defaultSettings} from '../public/lib/scoring.js';
import {research} from '../src/research.js';
import {aiFixture} from './ai-fixture.js';

export const now='2026-12-12T12:00:00Z';
const scenarios={
  phone:[['Pixel 30','Pixel 31'],'everyday battery charging smooth display camera and price'],
  laptop:[['Dell Flint 30 Laptop','Dell Flint 31 Laptop'],'college classes and required software'],
  headphones:[['Pixel Headphones 30','Pixel Headphones 31'],'studying in the library for long sessions'],
  housing:[['Elm Apartment','Oak Apartment'],'student commute and quiet study'],
  transport:[['Own a used car','Uber rides'],'occasional trips'],
  service:[['Oak plan','Elm plan'],'team software integration and short contract'],
  mixed:[['Orion Laptop','Skills Course subscription'],'learn a skill with a flexible schedule']
};
export const cases=Object.keys(scenarios);
export const reviewCases=[
  ['phone','Buying a phone'],['phone','Keeping or replacing a phone',undefined,{situation:'upgrade'}],
  ['laptop','College software'],['laptop','Video editing','professional video editing'],
  ['headphones','Studying in the library'],['headphones','Running','running workout'],
  ['housing','Commuting to campus'],['housing','Working from home','remote work internet'],
  ['transport','Eight trips a month'],['transport','Forty-four trips a month','daily commute'],
  ['service','Switching software plans'],['mixed','Equipment or a course']
];
export async function reviewCase([id,title,context,overrides]){
  const {r,s}=await makeCase(id,{context,overrides});
  if(id==='transport'&&context)s.tripsPerMonth=44;
  return {id,title,r,s};
}
export function fixtureData(id,context=scenarios[id][1],overrides={}){
  const names=scenarios[id][0],profile=profileFor(names);
  const supplied=['housing','service','mixed','transport'].includes(id);
  const options=validateOptions(names.map((name,i)=>({name,url:supplied?'https://unit'+i+'.example.org/details':''})));
  const scenario={profile,options,context,...overrides};
  const plan=decisionPlan(scenario);
  const interests=planInterests(plan,researchInterests(context),profile);
  const page=(title,host,path,raw_content)=>({title,url:'https://'+host+'/us/'+path,raw_content,published_date:now});
  const docs=options.map(({name},i)=>{
    const offer=value=>page(name+' offer','www.bestbuy.com','offer-'+i,
      '# '+name+'\nCurrent price: USD '+value+'\nMarket: US\nIn stock\nNew unlocked 128 GB');
    const spec=(text,host='support.google.com')=>page(name+' Specifications',host,'spec-'+i,'# '+name+'\n'+text);
    const review=text=>page(name+' review','www.pcmag.com','review-'+i,'# '+name+'\n'+text);
    const owner=(text,k=1)=>page(name+' experience','www.reddit.com','post-'+i+'-'+k,text);
    const supplied=text=>page(name,'unit'+i+'.example.org','terms','# '+name+'\n'+text);
    if(id==='phone')return [
      spec(['Weight: '+[162,178][i]+' grams','Display size: '+[6.1,6.3][i]+' inches','Video playback: Up to '+[18,26][i]+' hours',
        'Video playback (streamed): Up to '+[12,14][i]+' hours','Native refresh rate: '+[60,120][i]+' Hz',
        'Fast-charge capable: Up to 50% charge in around '+[30,25][i]+' minutes with '+[20,40][i]+'W adapter',
        'Base storage: 128 GB','Main camera: 48 MP'].join('\n')),offer([400,500][i]),
      ...(i?[owner('I noticed the battery drained before lunch.'),owner('I found the battery lasted all day at work.',2)]:[
        page(names.join(' vs '),'www.pcmag.com','lab',
          ['# '+names.join(' vs '),'## Tests','Method: mixed use web browsing loop at 200 nits on Wi-Fi',
            '| Test | Pixel 31 | Pixel 30 |','|---|---|---|','| Battery rundown test v2 | 12 hours | 11 hours |',
            '## Pixel 30','We noticed the battery drained during calls.','## Pixel 31','We found scrolling smooth during browsing.'].join('\n'))])
    ];
    if(id==='laptop')return [spec(['Weight: '+[1.2,1.8][i]+' kg','Base memory: '+[8,16][i]+' GB',
      'Base SSD: '+[256,512][i]+' GB','Display size: '+[13,15][i]+' inches','## Operating system','Windows 11'].join('\n'),'www.dell.com'),
      ...(i?[]:[page(names.join(' vs '),'www.pcmag.com','export',
        ['# '+names.join(' vs '),'Method: same project 4K clip using H264 codec and same export preset',
          '| Test | '+names.join(' | ')+' |','|---|---|---|','| Video export test v3 | 150 seconds | 90 seconds |'].join('\n'))])];
    if(id==='headphones')return [
      spec('Weight: '+[204,242][i]+' grams\nListening time: Up to '+[6,10][i]+' hours with active noise cancellation on'),
      review(i?'We found the headband uncomfortable during long sessions.':'We found the ear pads comfortable during long sessions.'),
      owner(i?'I noticed the ear tips slipped during my workout.':'I found the fit stayed secure while running.')];
    if(id==='housing')return [supplied('Monthly rent: USD '+[950,1050][i]+'\nFloor area: '+[500,630][i]+' sq ft.\nLease term: 12 months\nSecurity deposit: USD '+[500,750][i]+'\nInternet included in the unit.'),
      owner(i?'I found my room quiet during the evening.':'I noticed noise from the hallway during evening study.')];
    if(id==='service')return [supplied('Monthly cost: USD '+[15,25][i]+'\nUpfront cost: USD '+[100,0][i]+'\nContract term: '+[12,1][i]+' months\nTeam features include shared projects.\nIntegration requires an active account.')];
    if(id==='transport')return [owner(i?'I waited for pickup during the evening commute.':'I found parking difficult at work.')];
    return [supplied(i?'Completion time varies with practice.\nClasses are available on a weekly schedule.':'Practice requires access to training material.')];
  });
  return {scenario,interests,docs,plan};
}
export async function makeCase(id,{context,ai={run:async(_,input)=>aiFixture(input)},mutate,overrides,cache}={}){
  const {scenario,interests,docs,plan}=fixtureData(id,context,overrides);
  const {options,profile}=scenario;
  mutate?.(docs,interests);
  const result=await research({options,profile,interests,now,ai,cache,
    plan:options.map((option,i)=>({stage:'offline replay',option,query:'synthetic '+i,index:i})),
    search:async job=>docs[job.index]});
  const r={...result,...scenario,decisionPlan:plan};
  const s={...defaultSettings(r),weights:{...plan.weights},customPriorities:structuredClone(plan.customPriorities)};
  if(id==='phone')s.months=48;
  if(id==='housing')s.comparable.rent=true;
  if(id==='service')Object.assign(s.comparable,{monthly:true,upfront:true});
  if(id==='transport'||id==='mixed')Object.assign(s,{months:12,tripsPerMonth:id==='transport'?8:null,
    scenarioMonthly:{o1:id==='transport'?230:0,o2:id==='transport'?0:40},
    scenarioUpfront:{o1:id==='transport'?1200:750,o2:0},scenarioPerTrip:{o1:4,o2:19},compareTotals:true});
  return {r,s};
}
