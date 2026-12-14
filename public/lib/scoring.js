import {retailOffer} from './offers.js';
import {validateClaim,freshPriceClaim} from './evidence.js';
import {marketSources} from './market.js';
import {relevantBenchmarkGroups,benchmarkFocus} from './performance.js';
import {purchaseProfiles} from './research-plan.js';
import {valuePriority} from './preferences.js';
import {metrics,publicURL} from './domain.js';
import {decisionEvidence} from './decision-evidence.js';
import {suggestedCriteria,criterionInfo,criterionGroup,priorityList,mixedDecision,practicalGap,groups,requiresBasis,matchingBasis} from './criteria.js';
const ids=r=>r.options.map(o=>o.id);
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const nonnegative=v=>finite(v)&&v>=0;
const weight=(s,k)=>Math.max(0,Math.min(5,Math.round(Number(s.weights?.[k])||0)));
export const priceKey=profile=>({housing:'rent',service:'monthly',transport:'monthly'})[profile]||'price';
export function decisionLimits(raw={}){
  raw=raw&&typeof raw==='object'?raw:{};
  const budget=nonnegative(raw.budget)&&raw.budget<=10000000?raw.budget:null;
  const limits=Object.fromEntries(Object.entries(raw.limits||{}).filter(([k,l])=>Object.hasOwn(metrics,k)&&['min','max'].includes(l?.operator)&&nonnegative(l.value)&&l.value<=100000000).map(([k,l])=>[k,{operator:l.operator,value:l.value}]));
  return {budget,limits};
}
export function defaultSettings(report){
  const plan=suggestedCriteria(report);
  return {
    criteriaVersion:1,weights:plan.weights,customPriorities:plan.customPriorities,...decisionLimits(report.decisionLimits),
    userEvidence:{},scenarioHardware:{},scenarioHardwareConfirmed:{},ratings:{},checks:{},months:12,adjustments:{},assumedPrices:{},
    extraMonthly:{},extraUpfront:{},scenarioMonthly:{},scenarioUpfront:{},scenarioPerTrip:{},tripsPerMonth:null,
    compareTotals:false,
    comparable:report.options.every(o=>report.rows.price?.[o.id]?.priceBasis&&!report.rows.price[o.id].priceBasis.includes('grade unspecified')&&finite(report.rows.price[o.id].value))&&
      new Set(report.options.map(o=>report.rows.price[o.id].priceBasis)).size===1?{price:true}:{}
  };
}
// Stored settings and saved reports remain compatible with the previous schema.
export function restoreSettings(report,saved={}){
  const defaults=defaultSettings(report),isObject=v=>v&&typeof v==='object'&&!Array.isArray(v);
  const s={...defaults,...saved};
  for(const k of ['weights','ratings','checks','assumedPrices','adjustments','extraMonthly','extraUpfront','comparable','customPriorities','limits','scenarioMonthly','scenarioUpfront','scenarioPerTrip','userEvidence','scenarioHardware','scenarioHardwareConfirmed'])
    if(!isObject(s[k]))s[k]=defaults[k];
  // Do not silently reintroduce a deleted priority in an already saved report.
  if(!Object.hasOwn(saved,'weights'))s.weights=defaults.weights;
  if(!Object.hasOwn(saved,'customPriorities')&&Object.hasOwn(saved,'weights'))s.customPriorities={};
  if(!saved.criteriaVersion){
    for(const k of ['performance','personal','total'])if(!Object.hasOwn(s.weights,k)&&defaults.weights[k]>0)s.weights[k]=defaults.weights[k];
  }
  s.customPriorities=Object.fromEntries(Object.entries(s.customPriorities).filter(([k])=>criterionInfo(k,s)&&/^custom-\d+$/.test(k)).slice(0,8).map(([k,p])=>[k,{label:p.label,group:criterionGroup(k,s),ratings:isObject(p.ratings)?p.ratings:{},...(p.manual===true&&{manual:true})}]));
  return s;
}
export function performanceCriterion(r,requestedFocus){
  for(const group of relevantBenchmarkGroups(r,{...(r.insightInterests||{}),...(requestedFocus?{performanceFocus:requestedFocus}:{})})){
    const first=group[0],unit=first.unit.toLowerCase(),focus=benchmarkFocus(first.test);
    const duration=['ms','seconds','minutes','hours'].includes(unit);
    // Runtime/endurance is better when longer; elapsed completion time and
    // response/commute latency are better when shorter. Ambiguous tests stay unscored.
    const direction=['points','fps','mbps','gbps','iops'].includes(unit)?1:
      duration&&focus==='battery'?1:duration&&
      (['creative','commute','network'].includes(focus)||/response time|latency|time required|time to complete/i.test(first.test))?-1:0;
    if(focus==='battery'&&!duration)continue;
    if(!direction||!group.every(m=>m.test===first.test&&m.unit===first.unit&&m.method===first.method&&m.publisher===first.publisher&&m.sample===first.sample&&
      (!m.sample||['publisher test','aggregate'].includes(m.sample))))continue;
    return {group,label:first.test,unit:first.unit,direction,sourceIds:group.map(m=>m.sourceId)};
  }
  return null;
}
function ratingFor(r,s,key,id){
  const rating=key==='personal'?s.ratings?.[id]:s.customPriorities?.[key]?.ratings?.[id];
  if(!rating||!Number.isInteger(rating.value)||rating.value<1||rating.value>5)return null;
  if(rating.sourceId==='assumption')return rating.value;
  return r.sources?.some(src=>src.id===rating.sourceId&&src.optionId===id)?rating.value:null;
}
// A matched measurement can fill an existing suggested priority. Keep
// its physical units, direction and citations. Never write to ratings or
// rows, or infer a metric from the name of a user-created priority.
const measures={
  smoothness:{group:'display',label:'Native refresh rate',direction:1,gap:'refresh'},
  endurance:{group:'battery',label:'Tested battery runtime',direction:1,gap:'batteryTest'},
  charging:{group:'battery',label:'Measured charging time',direction:-1,gap:'charging'},
  export:{group:'performance',label:'Repeated export time',direction:-1,gap:'performance'}
};
// A matched higher-storage offer can put two different base models on
// equal footing. Verify every quoted configuration, including on reopen.
// Base rows and exact limits on those rows keep their original meaning.
function matchedOfferCapacity(r,s){
  if(!['phone','tablet'].includes(r.profile)||!weight(s,'capacity')||!r.rows.capacity||!r.rows.price||
    !matchingBasis(r,s,'price')||r.options.some(o=>nonnegative(s.assumedPrices?.[o.id])||
      !finite(r.rows.capacity[o.id]?.value)||!r.rows.price?.[o.id]?.priceBasis))return;
  const sources=marketSources(r.sources,r.profile);
  const values={};
  for(const o of r.options){
    const cell=r.rows.price[o.id];
    if(!finite(cell.value)||cell.status==='Conflict')return;
    for(const c of cell.claims||[]){
      const src=sources.find(x=>x.id===c.sourceId&&x.optionId===o.id&&x.model===o.name);
      if(!src||c.optionId!==o.id||c.key!=='price'||c.value!==cell.value||
        !validateClaim(c,sources)||!freshPriceClaim(c,src,r.date))continue;
      const offer=retailOffer(c.quote,src);
      const value=Number(offer?.configuration.match(/^(\d+) GB$/)?.[1]);
      if(offer?.basis===cell.priceBasis&&value>0){
        values[o.id]={value,sourceId:c.sourceId};break;
      }
    }
    if(!values[o.id])return;
  }
  if(r.options.every(o=>values[o.id].value===r.rows.capacity[o.id].value))return;
  return {group:'storage',label:'Offered storage',direction:1,gap:'capacity',unit:'GB',values};
}
function adaptiveMeasurements(r,s){
  const selected={};
  if(r.highStakes||r.mode!=='live'||!Array.isArray(r.sources)||
    new Set(r.sources.map(src=>src.id)).size!==r.sources.length)return selected;
  const capacity=matchedOfferCapacity(r,s);
  if(capacity)selected.capacity=capacity;
  if(!Array.isArray(r.decisionPlan?.factors)||!Object.keys(s.customPriorities||{}).some(k=>weight(s,k)))return selected;
  const existing=priorityList(r,s).filter(k=>['performance','batteryTest'].includes(k)&&weight(s,k)>0)
    .map(k=>performanceCriterion(r,k==='batteryTest'?'battery':undefined)?.group).filter(Boolean);
  for(const {key,topic,label,comparable:pair,records} of decisionEvidence(r,s)){
    const rule=measures[topic],priority=s.customPriorities?.[key];
    if(!rule||!priority||priority.manual||!weight(s,key)||priority.group!==rule.group||
      !r.decisionPlan.factors.some(f=>f?.key===key&&f.label===label&&f.id==='topic:'+label&&f.group===rule.group&&f.kind==='measurable'))continue;
    // Even a partially entered assessment changes the scale for the whole
    // comparison. A 1–5 minimum must never be satisfied by hours or Hz.
    if(s.limits?.[key]||Object.values(priority.ratings||{}).some(v=>v?.value!=null||v?.sourceId))continue;
    const first=pair[0];
    if(pair.length!==r.options.length||!r.options.every(o=>pair.some(m=>m.optionId===o.id&&
      finite(m.value)&&m.value>0&&m.unit===first.unit&&r.sources.some(src=>src.id===m.sourceId&&
        src.optionId===o.id&&src.model===o.name&&publicURL(src.url)&&src.excerpt.includes(m.quote)))))continue;
    if(topic==='smoothness'){
      if(weight(s,'refresh')&&r.rows.refresh)continue;
      if(!pair.every(m=>m.basis==='Native panel rate'&&m.unit==='Hz'&&m.kind==='Manufacturer rating'&&
        validateClaim({...m,key:'refresh'},r.sources)))continue;
    }else{
      // decisionEvidence reconstructs verifiedTestGroups from the source
      // passages. Do not choose among competing protocols or score a test
      // already used as the general performance or battery criterion.
      const sameTest=m=>['test','unit','method','publisher','sample'].every(k=>m[k]===first[k]);
      if(first.sample!=='publisher test'||!first.method||!pair.every(sameTest)||
        records.some(m=>m.test&&!sameTest(m))||existing.some(g=>sameTest(g[0])))continue;
      if(topic==='export'&&(!/\b(?:repeated|sustained|back[ -]to[ -]back|consecutive)\b/i.test(first.method)||
        !/\b(?:project|clip)\b/i.test(first.method)||!/\b(?:codec|preset)\b/i.test(first.method)))continue;
      if(topic==='endurance'&&!/\b[1-9]\d*\s*(?:nits|cd\/m2|% brightness)\b/i.test(first.method))continue;
    }
    selected[key]={...rule,topic,unit:first.unit,basis:first.method||first.basis,
      values:Object.fromEntries(pair.map(m=>[m.optionId,{value:m.value,sourceId:m.sourceId}]))};
  }
  return selected;
}
// The hardware used for a strict purchase requirement comes from
// the very offer supporting the current price, not a family spec sheet.
export function confirmedPurchaseHardware(r,id){
  const cell=r.rows.price?.[id];
  if(!Number.isFinite(cell?.value)||!cell.priceBasis)return null;
  for(const claim of cell.claims||[]){
    const src=r.sources?.find(x=>x.id===claim.sourceId&&x.optionId===id);
    if(!src||claim.optionId!==id||claim.key!=='price'||claim.value!==cell.value||!validateClaim(claim,r.sources))continue;
    const offer=retailOffer(claim.quote,src);
    if(offer?.basis===cell.priceBasis&&offer.value===cell.value&&offer.hardware)
      return {...offer.hardware,sourceId:src.id};
  }
  return null;
}
function scenarioHardware(r,s,id){
  if(r.profile!=='laptop'||!nonnegative(s.assumedPrices?.[id])||s.scenarioHardwareConfirmed?.[id]!==true)return null;
  const h=s.scenarioHardware?.[id];
  return h&&Number.isInteger(h.ram)&&h.ram>0&&h.ram<=512&&Number.isInteger(h.ssd)&&h.ssd>0&&h.ssd<=16000?h:null;
}
function purchaseHardware(r,s,id){
  return nonnegative(s.assumedPrices?.[id])?scenarioHardware(r,s,id):confirmedPurchaseHardware(r,id);
}
export function valueFor(r,s,key,id){
  return scoredValue(r,s,key,id,key.startsWith('custom-')||key==='capacity'?adaptiveMeasurements(r,s):null);
}
function scoredValue(r,s,key,id,measured){
  if(key==='total'){
    const estimate=s.compareTotals?costEstimate(r,s,id):null;
    return estimate&&!estimate.omitted?.length?estimate.total:null;
  }
  if(measured?.[key])return measured[key].values[id]?.value??null;
  if(key==='personal'||key.startsWith('custom-'))return ratingFor(r,s,key,id);
  if(key==='performance'||key==='batteryTest'){
    const match=performanceCriterion(r,key==='batteryTest'?'battery':undefined)?.group.find(m=>m.optionId===id);
    if(!match)return null;
    return key==='batteryTest'?match.value/({hours:1,minutes:60,seconds:3600,ms:3600000}[match.unit.toLowerCase()]||Infinity):match.value;
  }
  if(r.profile==='laptop'&&['ram','ssd'].includes(key)&&(Number.isFinite(r.rows.price?.[id]?.value)||nonnegative(s.assumedPrices?.[id]))){
    const hardware=purchaseHardware(r,s,id);
    if(Number.isFinite(hardware?.[key]))return hardware[key];
  }
  const assumed=s.assumedPrices?.[id];
  const value=key===priceKey(r.profile)&&nonnegative(assumed)?assumed:r.rows[key]?.[id]?.value;
  if(!finite(value))return null;
  return key===priceKey(r.profile)?Math.max(0,value+(s.adjustments?.[id]||0)):value;
}
export const needsBasis=requiresBasis;
function comparableValue(r,s,k,options,measured){
  return matchingBasis(r,s,k,options)&&options.every(o=>finite(scoredValue(r,s,k,o.id,measured)));
}
const limitsFor=(r,s)=>Object.entries(s.limits||{}).filter(([key,limit])=>
  criterionInfo(key,s)&&(Object.hasOwn(r.rows,key)||priorityList(r,s).includes(key))&&['min','max'].includes(limit?.operator)&&nonnegative(limit.value));
function requirementState(r,s,o){
  const notes=[];
  const costKey=mixedDecision(r).combinedCosts?'total':priceKey(r.profile);
  if(nonnegative(s.budget)){
    const cost=valueFor(r,s,costKey,o.id);
    if(r.mode==='live'&&['rent','monthly'].includes(costKey)&&cost!==null&&!matchingBasis(r,s,costKey)){
      notes.push({state:'Budget unknown',label:'Budget',detail:'Confirm that the listed amount covers the intended room, plan or service period in What-if analysis.'});
    }else if(cost===null)notes.push({state:'Budget unknown',label:'Budget',detail:'Cost is unknown.'});
    else if(cost>s.budget)notes.push({state:'Over budget',label:'Budget',detail:'Cost exceeds your maximum.'});
  }
  if(r.requirements?.trim()&&s.checks?.[o.id]!==true)
    notes.push({state:s.checks?.[o.id]===false?'Requirement unmet':'Requirement unchecked',label:'Your deal-breakers',detail:s.checks?.[o.id]===false?'You marked this option as not meeting your requirements.':'You have not confirmed whether this option meets your requirements.'});
  for(const [k,limit] of limitsFor(r,s)){
    const purchaseRequired=r.mode==='live'&&r.profile==='laptop'&&['ram','ssd'].includes(k);
    const configured=Number.isFinite(purchaseHardware(r,s,o.id)?.[k]);
    const v=purchaseRequired&&!configured?null:k.startsWith('custom-')?ratingFor(r,s,k,o.id):
      k==='capacity'?r.rows.capacity?.[o.id]?.value:valueFor(r,s,k,o.id),label=criterionInfo(k,s).label;
    if(purchaseRequired&&!configured){notes.push({state:'Requirement unchecked',label,detail:'Available or base hardware is not a confirmed current purchase configuration.'});continue;}

    if(!finite(v))notes.push({state:'Requirement unchecked',label,detail:'The required value is unknown.'});
    else if(limit.operator==='min'?v<limit.value:v>limit.value)notes.push({state:'Requirement unmet',label,detail:'Does not meet your '+(limit.operator==='min'?'minimum':'maximum')+' of '+limit.value+'.'});
  }
  const failure=notes.find(n=>['Over budget','Requirement unmet'].includes(n.state));
  return {state:failure?.state||notes[0]?.state||'Eligible',issues:notes};
}
function groupRows(r,s,keys){
  const buckets=new Map();
  for(const k of keys){
    const group=criterionGroup(k,s);
    if(!buckets.has(group))buckets.set(group,[]);
    buckets.get(group).push(k);
  }
  // Once a confirmed horizon total is selected, its component costs must
  // not also vote in the cost group. Keep their original slider values.
  if(weight(s,'total')&&buckets.has('cost')&&buckets.get('cost').includes('total')){
    buckets.set('cost',['total']);
  }
  return [...buckets].map(([id,keys])=>({id,label:groups[id],keys,weight:Math.max(...keys.map(k=>weight(s,k)))}));
}
export function score(r,s){
  const eligibleStates=r.options.map(o=>({...o,...requirementState(r,s,o)}));
  const eligible=eligibleStates.filter(o=>o.state==='Eligible');
  const unresolved=eligibleStates.some(o=>['Requirement unchecked','Budget unknown'].includes(o.state));
  // An excluded option cannot block evidence coverage for eligible options.
  // Unchecked requirements are handled separately and never silently excluded.
  const scope=eligible.length?eligible:r.options;
  const active=priorityList(r,s).filter(k=>weight(s,k)>0);
  const grouped=groupRows(r,s,active);
  const measured=adaptiveMeasurements(r,s);
  const comparable=grouped.flatMap(g=>g.keys.filter(k=>comparableValue(r,s,k,scope,measured)));
  const missing=grouped.flatMap(g=>g.keys.filter(k=>!comparable.includes(k)));
  const groupsResult=grouped.map(g=>{
    const wanted=g.keys.reduce((a,k)=>a+weight(s,k),0);
    const available=g.keys.filter(k=>comparable.includes(k));
    const covered=available.reduce((a,k)=>a+weight(s,k),0);
    return {...g,available,missing:g.keys.filter(k=>!available.includes(k)),coverage:covered/wanted};
  });
  const totalWeight=groupsResult.reduce((a,g)=>a+g.weight,0);
  const availableWeight=groupsResult.reduce((a,g)=>a+g.weight*g.coverage,0);
  const coverage=totalWeight?availableWeight/totalWeight:0;
  const direction=k=>['performance','batteryTest'].includes(k)?performanceCriterion(r,k==='batteryTest'?'battery':undefined)?.direction:criterionInfo(k,s).direction;
  const ranked=eligibleStates.map(o=>{
    const parts=groupsResult.filter(g=>g.coverage>0&&o.state==='Eligible').map(g=>{
      const measurements=g.available.map(k=>{
        const metric=measured[k];
        const values=scope.map(x=>scoredValue(r,s,k,x.id,measured)),v=scoredValue(r,s,k,o.id,measured);
        const best=(metric?.direction??direction(k))>0?Math.max(...values):Math.min(...values);
        const difference=practicalGap(metric?.gap||k,best,v);
        const fit=difference?Math.max(0,100*(1-Math.abs(best-v)/Math.max(...values.map(Math.abs),1))):100;
        const rating=k==='personal'?s.ratings?.[o.id]:s.customPriorities?.[k]?.ratings?.[o.id];
        const hardware=r.profile==='laptop'&&['ram','ssd'].includes(k)?purchaseHardware(r,s,o.id):null;
        const sourceIds=metric?[metric.values[o.id].sourceId]:hardware?[hardware.sourceId].filter(Boolean):['performance','batteryTest'].includes(k)?[performanceCriterion(r,k==='batteryTest'?'battery':undefined)?.group.find(m=>m.optionId===o.id)?.sourceId].filter(Boolean):
          rating?[rating.sourceId].filter(id=>id&&id!=='assumption'):
          k==='total'||k===priceKey(r.profile)&&nonnegative(s.assumedPrices?.[o.id])?[]:
          (r.rows[k]?.[o.id]?.claims||[]).map(c=>c.sourceId);
        return {key:k,fit,weight:weight(s,k),value:v,best,withinThreshold:!difference&&v!==best,sourceIds:[...new Set(sourceIds)],...(hardware?{basis:hardware.sourceId?'Confirmed purchase configuration':'User-assumed configuration'}:{})};
      });
      const fit=measurements.reduce((a,p)=>a+p.fit*p.weight,0)/measurements.reduce((a,p)=>a+p.weight,0);
      return {group:g.id,key:g.id,fit,weight:g.weight*g.coverage,measurements};
    });
    const points=parts.reduce((a,p)=>a+p.fit*p.weight,0);
    return {...o,score:o.state==='Eligible'&&availableWeight?points/availableWeight:null,parts,
      lower:totalWeight?points/totalWeight:0,upper:totalWeight?(points+100*(totalWeight-availableWeight))/totalWeight:100};
  }).sort((a,b)=>Number(b.state==='Eligible')-Number(a.state==='Eligible')||(b.score??-1)-(a.score??-1));
  let title='More evidence needed',reason='There are too few shared measurements for a fair ranking.';
  const top=ranked.filter(o=>o.state==='Eligible');
  const costKey=grouped.find(g=>g.id==='cost')?.keys.includes('total')?'total':priceKey(r.profile);
  const criticalMissing=missing.filter(k=>weight(s,k)>=4);
  const valueRequested=valuePriority(r.context)&&weight(s,costKey)>0;
  const performanceRequested=weight(s,'performance')>0&&purchaseProfiles.has(r.profile)&&/\b(?:price.to.performance|price\/performance|performance per dollar)\b/i.test(r.context||'');
  const missingLabels=criticalMissing.map(k=>criterionInfo(k,s).label).join(', ');
  let definitive=false;
  if(r.highStakes){title='Review with a qualified professional';reason='Use these sources to prepare questions. A personal recommendation is withheld for this decision.';}
  else if(unresolved){title='Check your requirements';reason='A budget or deal-breaker still needs confirmation.';}
  else if(!eligible.length){title='No option meets your limits';reason='Review your budget and deal-breakers below.';}
  else if(valueRequested&&!comparable.includes(costKey)){title='Compare prices to judge value';reason='Your value priority needs comparable costs. You can try your own equivalent assumptions in What-if analysis.';}
  else if(performanceRequested&&!comparable.includes('performance')){title='Comparable performance needed';reason='Comparable prices alone do not establish price-to-performance for your intended use.';}
  else if(criticalMissing.length){reason='Important missing or unmatched evidence: '+missingLabels+'.';}
  else if(coverage<.65||!comparable.length){reason='Less than 65% of your grouped priority weight has shared evidence.';}
  else if(top.length===1){title=top[0].name;reason='The only option within your confirmed limits, with enough evidence for the selected priorities.';definitive=true;}
  else if(top[0].score-top[1].score<4){title='A close call';reason='The leading fit estimates are less than four points apart. Minor differences are treated as ties.'; }
  else if(top.slice(1).some(o=>top[0].lower-o.upper<4)){
    reason='Missing evidence could change which option leads. The available measurements alone cannot settle the decision.';
  }else{title=top[0].name;reason='The highest grouped fit estimate for your priorities.'+(missing.length?' The lead remains even if the missing measurements favor another eligible option.':' All selected priority groups have shared inputs.');definitive=true;}
  const shown=definitive||title==='A close call';
  if(!shown){
    for(const o of ranked)o.score=null;
    ranked.sort((a,b)=>ids(r).indexOf(a.id)-ids(r).indexOf(b.id));
  }
  const assumed=active.some(k=>(k==='personal'||k.startsWith('custom-'))&&scope.some(o=>(k==='personal'?s.ratings?.[o.id]:s.customPriorities[k]?.ratings?.[o.id])?.sourceId==='assumption'))||
    Object.values(r.rows).some(row=>Object.values(row).some(c=>c.status==='User-provided'))||Object.keys(s.assumedPrices||{}).length>0||Object.values(s.adjustments||{}).some(v=>v!==0)||s.compareTotals;
  return {ranked,comparable,coverage,title,reason,groups:groupsResult,missing,criticalMissing,definitive,assumed,
    ...(Object.keys(measured).length&&{measured})};
}
export function costEstimate(r,s,id){
  const months=Math.min(120,Math.max(1,Math.round(s.months||12)));
  if(mixedDecision(r).combinedCosts){
    // For unlike cost models require each component, including explicit
    // zero for non-applicable charges. Never infer Uber usage or car costs.
    const transport=r.profile==='transport';
    const value=(group,...fallback)=>nonnegative(s[group]?.[id])?s[group][id]:fallback.find(nonnegative);
    const monthly=value('scenarioMonthly',r.rows.monthly?.[id]?.value);
    const upfront=value('scenarioUpfront',r.rows.upfront?.[id]?.value,r.rows.price?.[id]?.value);
    const perTrip=transport?value('scenarioPerTrip',r.rows.trip?.[id]?.value):0;
    if(![monthly,upfront,perTrip].every(nonnegative)||(perTrip>0&&!nonnegative(s.tripsPerMonth)))return null;
    const tripCost=perTrip*(s.tripsPerMonth||0);
    return {months,total:Math.round(100*(upfront+(monthly+tripCost)*months))/100,assumed:true,components:{monthly,upfront,perTrip,tripsPerMonth:s.tripsPerMonth}};
  }
  const key=priceKey(r.profile),primary=valueFor(r,s,key,id);
  if(!finite(primary))return null;
  const recurring=['rent','monthly'].includes(key),secondKey=recurring?'upfront':'monthly';
  const override=s[recurring?'scenarioUpfront':'scenarioMonthly']?.[id];
  const second=nonnegative(override)?override:r.rows[secondKey]?.[id]?.value;
  const base=recurring?primary*months:primary,other=finite(second)?second*(recurring?1:months):0;
  return {months,total:Math.round(100*(base+other+(s.extraMonthly?.[id]||0)*months+(s.extraUpfront?.[id]||0)))/100,
    omitted: Object.hasOwn(r.rows,secondKey)&&!finite(second)?[metrics[secondKey].label]:[]};
}
