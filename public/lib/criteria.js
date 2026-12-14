// Local decision planning. The research engine keeps its checked measurement
// catalog; these preferences never create facts or require another API call.
import { metrics, criteriaFor, typeFor } from './domain.js';

export const groups = {
  cost: 'Cost', liquidity: 'Cash needed upfront', battery: 'Battery life',
  portability: 'Portability', storage: 'Storage', performance: 'Performance',
  display: 'Display', camera: 'Camera', connectivity: 'Connectivity',
  travel: 'Travel time', space: 'Living space', flexibility: 'Flexibility',
  personal: 'Fit for your goals', reliability: 'Reliability', comfort: 'Comfort',
  compatibility: 'Compatibility'
};
const groupKeys = {
  cost:['price','rent','monthly','upfront','trip','total'], liquidity:['deposit'],
  battery:['playback','streamed','web','video','listening','runtime','batteryTest'],
  portability:['grams','weight'], storage:['capacity','ssd'], performance:['ram','performance'],
  display:['display','refresh'], camera:['camera'], connectivity:['thunderbolt'],
  travel:['commute','time'], space:['area'], flexibility:['term','lease'], personal:['personal']
};
export const groupFor = key => Object.keys(groupKeys).find(g=>groupKeys[g].includes(key)) || 'personal';

export const extraMetrics = {
  batteryTest:{label:'Measured battery endurance',unit:'hours',direction:1,basis:'Same independent battery test version, brightness, workload and method.'},
  performance:{label:'Measured performance for your use',unit:'',direction:1,basis:'Same benchmark, version, publisher and test method; only the relevant workload.'}
};
export function mixedDecision(report) {
  const names=report.options.map(o=>o.name),types=new Set(names.map(typeFor).filter(t=>t!=='general'));
  const travelModes=names.map(n=>/\b(?:uber|lyft|ride.?hail|rideshare|taxi)\b/i.test(n)?'ride':
    /\b(?:car|vehicle|drive|driving|owning|buying)\b/i.test(n)?'car':
    /\b(?:bus|train|transit|metro)\b/i.test(n)?'transit':
    /\b(?:bike|biking|walk|walking)\b/i.test(n)?'active':'unknown');
  const crossType=types.size>1;
  return {crossType, differentTravel:report.profile==='transport'&&new Set(travelModes.filter(m=>m!=='unknown')).size>1,
    combinedCosts:(report.profile==='general'&&crossType)||report.profile==='transport'&&new Set(travelModes.filter(m=>m!=='unknown')).size>1};
}
const mainCost=profile=>({housing:'rent',service:'monthly',transport:'monthly'})[profile]||'price';
const costPriority=/\b(?:price|affordab\w*|budget|cost|value|cheap\w*|economical|savings?)\b/i;
const goalRules=[
  [/\b(?:battery|endurance|long lasting|away from (?:a )?(?:plug|charger))\b/i,['playback','web','listening','runtime']],
  [/\b(?:stream(?:ing|ed)?|watch(?:ing)? videos?|movies?)\b/i,['streamed','video']],
  [/\b(?:everyday|daily use|personal use)\b/i,['playback','web','listening','runtime','monthly','commute']],
  [/\b(?:carry|portable|portability|lightweight|travel light|backpack)\b/i,['grams','weight']],
  [/\b(?:commute|travel time|walk(?:ing)? distance|near campus|getting to work)\b/i,['commute','time']],
  [/\b(?:space|spacious|room to work|room size|square feet)\b/i,['area']],
  [/\b(?:storage|large files|capacity)\b/i,['capacity','ssd']],
  [/\b(?:memory|RAM|multitask(?:ing)?)\b/i,['ram']],
  [/\b(?:ports?|connectivity|thunderbolt)\b/i,['thunderbolt']],
  [/\b(?:refresh rate|high refresh|smooth display)\b/i,['refresh']],
  [/\b(?:short contract|no contract|cancel|commitment|flexib\w*)\b/i,['term']],
  [/\b(?:deposit|move.in cash)\b/i,['deposit']]
];
const qualitativeGoals=[
  [/\b(?:audio quality|sound quality|bass|sound clarity)\b/i,'Sound quality','personal'],
  [/\b(?:call quality|microphone|voice clarity)\b/i,'Call quality','personal'],
  [/\b(?:reliab\w*|durab\w*|maintenance|repair|dependab\w*)\b/i,'Reliability and maintenance','reliability'],
  [/\b(?:comfort|quiet|noise|peaceful|ergonom\w*)\b/i,'Comfort and noise','comfort'],
  [/\b(?:compatib\w*|software support|specific apps?|ecosystem|accessibility)\b/i,'Compatibility with my needs','compatibility'],
  [/\b(?:photo\w*|camera|photography)\b/i,'Photo and video quality','camera'],
  [/\b(?:screen size|display size|large screen|small screen)\b/i,'Screen size for my use','display'],
  [/\b(?:content|catalog(?:ue)?|movies|music library|course selection)\b/i,'Access to the content I need','personal'],
  [/\b(?:flexib\w*|convenien\w*|on.demand|schedule|freedom)\b/i,'Convenience and flexibility','flexibility'],
  [/\b(?:safety|security|privacy)\b/i,'Safety and security','personal']
];
const performanceIntent=/\b(?:performance|processors?|CPU|benchmark|gaming|games|fps|rendering|editing|productivity|multitasking|latency|throughput|coding|programming)\b/i;
const performanceProfiles=new Set(['phone','tablet','laptop','device','electronics','headphones','television','wearable','service','transport']);
const baseWeights={
  housing:{rent:3,area:3,commute:2,deposit:1},
  transport:{monthly:3,commute:3,upfront:1,trip:0},
  service:{monthly:3,upfront:1,term:2},
  phone:{price:3,playback:3,streamed:2,grams:1,capacity:2},
  laptop:{price:3,ram:3,ssd:2,weight:2,web:2,video:1},
  tablet:{price:3,capacity:2,grams:2,web:2},
  headphones:{price:3,listening:3,grams:1},
  television:{price:3,refresh:2},
  wearable:{price:3,grams:2},
  electronics:{price:3,grams:0},
  device:{price:3,web:3,video:2,weight:2,ssd:2},
  general:{price:3,monthly:3,time:2,term:1}
};
export function suggestedCriteria(report) {
  const context=report.context||'', keys=Object.keys(report.rows||Object.fromEntries(criteriaFor(report.profile,report.options.map(o=>o.name)).map(k=>[k,{}])));
  const mixed=mixedDecision({...report,options:report.options||[]});
  const weights=Object.fromEntries(keys.map(k=>[k,metrics[k]?.direction?(baseWeights[report.profile]?.[k]??1):0]));
  for(const [pattern,fields] of goalRules) if(pattern.test(context))
    for(const k of fields) if(Object.hasOwn(weights,k)&&metrics[k].direction) weights[k]=5;
  for(const k of keys) if(metrics[k]?.direction&&context.toLowerCase().includes(metrics[k].label.toLowerCase()))weights[k]=5;
  if(costPriority.test(context)&&Object.hasOwn(weights,mainCost(report.profile)))weights[mainCost(report.profile)]=5;
  if(mixed.combinedCosts){
    for(const k of groupKeys.cost)if(Object.hasOwn(weights,k))weights[k]=0;
    weights.total=5;
  }
  // Scores cannot treat processor names, RAM, or camera resolution as a
  // measured performance/quality result. Missing measurements remain visible.
  const batteryIntent=/\b(?:battery|endurance|runtime)\b/i.test(context);
  if(performanceProfiles.has(report.profile)&&(performanceIntent.test(context)||
    batteryIntent&&!groupKeys.battery.some(k=>keys.includes(k)&&metrics[k].direction))){
    weights.performance=5;
    if(weights.ram===3)weights.ram=1;
  }
  if(report.profile==='laptop'&&batteryIntent){
    weights.batteryTest=5;
    // Different manufacturer claims are context, not a second battery vote.
    for(const key of ['web','video'])if(Object.hasOwn(weights,key))weights[key]=0;
    if(!performanceIntent.test(context))weights.performance=0;
  }
  const customPriorities={};
  for(const [pattern,label,group] of qualitativeGoals){
    if((pattern.test(context)||group==='compatibility'&&report.profile==='laptop'&&/\b(?:coding|programming)\b/i.test(context))&&Object.keys(customPriorities).length<4){
      const id='custom-'+(Object.keys(customPriorities).length+1);
      customPriorities[id]={label,group,ratings:{}};
      weights[id]=4;
    }
  }
  // A generic fit check is a fallback for unlike options, not another
  // vote for a goal already captured by an explicit shared priority.
  if(mixed.crossType||mixed.differentTravel){
    const explicitOutcome=Object.entries(weights).some(([k,w])=>w>=4&&
      !groupKeys.cost.includes(k)&&k!=='personal');
    weights.personal=explicitOutcome?0:4;
  }
  return {weights,customPriorities,mixed};
}
export function criterionInfo(key,settings={}){
  if(Object.hasOwn(metrics,key))return metrics[key];
  if(Object.hasOwn(extraMetrics,key))return extraMetrics[key];
  const custom=settings.customPriorities?.[key];
  if(/^custom-[1-9]\d{0,3}$/.test(key)&&custom&&typeof custom.label==='string'&&custom.label.trim()&&custom.label.length<=80)
    return {label:custom.label,unit:'out of 5',direction:1,basis:'Your own assessment against the same goal, with a source or clearly marked assumption.'};
  return null;
}
export const criterionGroup=(key,s={})=>Object.hasOwn(groups,s.customPriorities?.[key]?.group)?s.customPriorities[key].group:groupFor(key);
export function priorityKeys(report){
  return Object.entries(suggestedCriteria(report).weights).filter(([k,w])=>w>=4&&Object.hasOwn(metrics,k)&&!['total','personal'].includes(k)).map(([k])=>k);
}
export function priorityList(report,settings){
  const keys=[...Object.keys(report.rows),'performance',...(report.profile==='laptop'?['batteryTest']:[]),'personal','total',...Object.keys(settings.customPriorities||{})];
  return [...new Set(keys)].filter(k=>criterionInfo(k,settings)?.direction&&
    (k!=='performance'||performanceProfiles.has(report.profile)||settings.weights?.performance>0)&&
    (k!=='total'||settings.weights?.total>0||settings.compareTotals));
}
export function addPriority(settings,label,group='personal'){
  label=String(label||'').trim();
  if(!label||label.length>80||!Object.hasOwn(groups,group))return null;
  settings.customPriorities??={};
  if(Object.keys(settings.customPriorities).length>=8||
    Object.values(settings.customPriorities).some(p=>p.label.toLowerCase()===label.toLowerCase()))return null;
  let n=1;while(Object.hasOwn(settings.customPriorities,'custom-'+n))n++;
  const key='custom-'+n;
  // A removed suggestion's key can be reused for a personal priority.
  settings.customPriorities[key]={label,group,ratings:{},manual:true};
  settings.weights[key]=3;
  return key;
}
export function removePriority(s,key){
  if(!/^custom-\d+$/.test(key)||!Object.hasOwn(s.customPriorities||{},key))return false;
  delete s.customPriorities[key];delete s.weights[key];delete s.limits?.[key];return true;
}
// Both relative and absolute thresholds are needed. A 1g or 1-minute
// difference should not outweigh a material price difference.
const minimumGap={grams:5,weight:.05,playback:1,streamed:1,web:1,video:1,listening:1,runtime:1,
  commute:2,time:.1,price:10,rent:10,monthly:2,upfront:5,deposit:10,total:10,trip:.5,
  area:25,capacity:8,ssd:16,ram:2,refresh:5,display:.2,term:1,personal:1};
export function practicalGap(key,a,b) {
  if(!Number.isFinite(a)||!Number.isFinite(b))return false;
  const delta=Math.abs(a-b),floor=key.startsWith('custom-')?1:(minimumGap[key]??0);
  return delta>0&&delta>=floor&&delta/Math.max(Math.abs(a),Math.abs(b),1)>=.03;
}

export function requiresBasis(r,k,s={}){
  return r.mode!=='demo'&&((r.profile==='laptop'&&['web','video'].includes(k))||['commute','trip','time','price','ssd','monthly','rent','upfront'].includes(k)||
    (k===mainCost(r.profile)&&Object.values(s.assumedPrices||{}).some(Number.isFinite)));
}
export function matchingBasis(r,s,k,options=r.options){
  if(requiresBasis(r,k,s)&&!s.comparable?.[k])return false;
  // Confirming totals cannot bypass conflicting configurations or grades.
  if(k==='total'&&r.rows?.price&&!mixedDecision(r).combinedCosts&&
    !matchingBasis(r,{...s,comparable:{...s.comparable,price:true}},'price',options))return false;
  if(r.profile==='housing'&&['rent','total'].includes(k)&&r.mode!=='demo'){
    const leases=options.filter(o=>!Number.isFinite(s.assumedPrices?.[o.id])).map(o=>r.rows.lease?.[o.id]);
    if(leases.some(c=>c?.status==='Conflict')||new Set(leases.map(c=>c?.value).filter(Number.isFinite)).size>1)return false;
  }
  if(k==='price'){
    if(r.profile==='laptop'&&options.some(o=>Number.isFinite(s.assumedPrices?.[o.id]))){
      const configurations=options.map(o=>Number.isFinite(s.assumedPrices?.[o.id])?(s.scenarioHardwareConfirmed?.[o.id]?s.scenarioHardware?.[o.id]:null):r.rows.price?.[o.id]?.purchaseConfiguration);
      if(configurations.every(h=>h&&Number.isFinite(h.ram)&&Number.isFinite(h.ssd))&&new Set(configurations.map(h=>h.ram+'|'+h.ssd)).size!==1)return false;
    }
    const actual=options.filter(o=>!Number.isFinite(s.assumedPrices?.[o.id]));
    const bases=actual.map(o=>r.rows.price?.[o.id]?.priceBasis);
    if(bases.some(Boolean)&&(!bases.every(b=>b&&!b.includes('grade unspecified'))||new Set(bases).size!==1))return false;
  }
  return true;
}
