import {metrics,highStakes} from './domain.js';
import {matchingBasis,mixedDecision,practicalGap} from './criteria.js';
import {validateClaim,freshPriceClaim} from './evidence.js';
import {retailOffer} from './offers.js';
import {marketSources} from './market.js';
import {decisionEvidence} from './decision-evidence.js';
import {performanceCriterion} from './scoring.js';
import {benchmarkFocus} from './performance.js';
import {decisionContext,contextFrames,alignedEvidence} from './decision-context.js';

// The model can connect findings and choose a relevant situation. It has
// no text, number, source URL, score or recommendation field to populate.
const uses={
  playback:['downloaded_video'],streamed:['streaming'],listening:['long_sessions'],
  weight:['daily_carry'],grams:['daily_carry'],capacity:['offline_files'],
  area:['work_space','shared_space'],deposit:['move_in_cash'],term:['changing_plans'],
  refresh:['scrolling','games'],smoothness:['scrolling','games'],endurance:['away_from_power'],
  charging:['short_breaks'],export:['repeated_exports'],gaming:['games'],daily:['heavy_tasks'],
  productivity:['heavy_tasks'],network:['large_transfers'],creative:['heavy_tasks']
};
export const implications={
  downloaded_video:'The rating matters most on trips with downloaded video. Calls and browsing use power differently.',
  streaming:'The rating is most useful for streaming away from outlets. Signal strength and brightness can change it.',
  long_sessions:'If you listen longer than the shorter rating, check whether you can recharge during a break.',
  daily_carry:'For a daily commute, include the charger or case in the weight you carry. Try both before paying extra for a small difference.',
  offline_files:'Extra space helps with large games and offline files. Check your current usage and the capacity of the exact offer.',
  work_space:'For remote work, check whether the extra space fits your desk away from shared rooms.',
  shared_space:'If you share the unit, check how much of that space is private and how much is hallway or common area.',
  move_in_cash:'A smaller deposit leaves more cash at move-in. Check the refund conditions and include nonrefundable fees in What-if.',
  changing_plans:'A shorter commitment can help if you expect to switch. Check the cancellation fee and renewal price.',
  scrolling:'A higher native rate can make scrolling look smoother in supported apps. Still pages benefit less.',
  games:'Check the games and graphics settings you actually use. A higher display limit alone cannot guarantee a higher frame rate.',
  away_from_power:'The measured gap matters most if the shorter run would force a charging break. Brightness and workload can change it.',
  short_breaks:'A faster top-up helps between classes or meetings only with a compatible charger and the same starting charge.',
  repeated_exports:'For repeated exports, multiply the time saved by the number of projects. Check your own codec and effects.',
  heavy_tasks:'A higher benchmark score may help on demanding workloads. Try your own apps before paying more for messaging or browsing.',
  large_transfers:'A throughput advantage matters for large transfers. Check your location and service tier at busy hours.'
};
const ratings=['playback','streamed','listening'];
const validCell=(cell,k,o,sources,now)=>{
  if(!Number.isFinite(cell?.value)||!['Strong','Moderate'].includes(cell.status))return;
  return cell.claims?.find(c=>c.key===k&&c.optionId===o.id&&c.value===cell.value&&validateClaim(c,sources)&&
    sources.some(s=>s.id===c.sourceId&&s.optionId===o.id&&s.model===o.name&&
      !s.localIdentity?.contextOnly&&s.category!=='User document'&&
      (!ratings.includes(k)||s.category==='Official')&&
      (k!=='price'||cell.priceBasis&&retailOffer(c.quote,s)?.basis===cell.priceBasis&&freshPriceClaim(c,s,now))));
};
const number=n=>Number(n.toFixed(3));
export function comparedFacts(r,s,readings=decisionEvidence(r,s)){
  if(r.options.length!==2||r.highStakes||highStakes(r.options.map(o=>o.name).join(' '))||
    mixedDecision(r).crossType||mixedDecision(r).differentTravel)return [];
  const sources=marketSources(r.sources||[],r.profile);
  const options=r.options;
  const interests=r.insightInterests||{};
  const facts=[];
  const weight=k=>s?s.weights[k]||0:interests.priorityKeys?.includes(k)?5:3;
  const add=(id,label,unit,direction,records,kind,importance,basis='')=>{
    if(!importance||!records?.length||facts.some(f=>f.id===id))return;
    const pair=options.map(o=>records.find(m=>m?.optionId===o.id));
    if(!pair.every(m=>Number.isFinite(m?.value)&&sources.some(x=>x.id===m.sourceId&&x.optionId===m.optionId&&x.model===options.find(o=>o.id===m.optionId).name)))return;
    const [a,b]=pair.map(m=>m.value);
    const meaningful=practicalGap(id==='smoothness'?'refresh':id,a,b);
    // A small or zero measured gap can qualify a large published rating.
    if(!meaningful&&id!=='endurance')return;
    const favors=meaningful?options[(a-b)*direction>0?0:1].id:null;
    facts.push({id,label,kind,unit,basis,direction,importance,favors,delta:number(Math.abs(a-b)),
      uses:uses[id]||[],values:pair.map(({optionId,sourceId,value})=>({optionId,sourceId,value}))});
  };
  for(const k of ['price','playback','streamed','listening','grams','weight','capacity','refresh','area','deposit','term']){
    const cells=options.map(o=>r.rows[k]?.[o.id]);
    if(k==='price'&&(!cells[0]?.priceBasis||!matchingBasis(r,s||{comparable:{price:true}},k)||
      s&&['assumedPrices','adjustments','extraMonthly','extraUpfront'].some(key=>Object.values(s[key]||{}).some(v=>Number.isFinite(v)&&(key==='assumedPrices'||v!==0)))))continue;
    // A base storage difference says nothing about two price-matched SKUs.
    if(k==='capacity'&&options.some(o=>r.rows.price?.[o.id]?.priceBasis))continue;
    const pair=cells.map((cell,i)=>validCell(cell,k,options[i],sources,r.date));
    if(!pair.every(Boolean))continue;
    const metric=metrics[k];
    add(k,metric.label,metric.unit,metric.direction,pair,k==='price'?'offer':ratings.includes(k)?'rating':'published',
      weight(k),k==='price'?cells[0].priceBasis:metric.basis);
  }
  for(const f of readings){
    if(!['smoothness','endurance','charging','export'].includes(f.topic)||!f.comparable.length)continue;
    const m=f.comparable[0];
    add(f.topic,m.test||m.label,m.unit,['charging','export'].includes(f.topic)?-1:1,f.comparable,
      m.test?'test':'published',f.weight,m.method||m.basis);
  }
  for(const focus of new Set([interests.performanceFocus,interests.battery?'battery':null].filter(Boolean))){
    const p=performanceCriterion({...r,sources},focus);
    if(!p)continue;
    const type=benchmarkFocus(p.label);
    const id=type==='battery'?'endurance':type==='creative'&&p.direction<0?'export':type;
    if(!uses[id]||p.direction<0&&id!=='export'||id==='gaming'&&!/^(?:points|fps)$/i.test(p.unit))continue;
    if(id==='export'&&!/\b(?:project|clip|codec|export|render|preset)\b/i.test(p.group[0].method||''))continue;
    if(readings.some(f=>f.topic===id&&f.status==='Conflicting results'))continue;
    const rank=weight('performance')||(id==='endurance'?Math.max(weight('batteryTest'),...ratings.map(weight)):0);
    add(id,p.label,p.unit,p.direction,p.group,'test',rank,p.group[0].method);
  }
  return facts.sort((a,b)=>b.importance-a.importance||Number(b.kind==='test')-Number(a.kind==='test'));
}

function relation(a,b){
  if(a.id===b.id||!a.favors||!a.uses.length)return;
  if(b.id==='price')return a.favors===b.favors?'lower_cost':'premium';
  if(ratings.includes(a.id)&&b.id==='endurance')return 'check_rating';
  if(!b.favors||ratings.includes(a.id)&&ratings.includes(b.id)||a.id==='endurance'&&ratings.includes(b.id))return;
  return a.favors===b.favors?'combined_benefit':'tradeoff';
}
export function possibleLinks(facts){
  const links=[];
  for(const a of facts)for(const b of facts){
    const type=relation(a,b);
    if(type)for(const use of a.uses)links.push({primary:a.id,secondary:b.id,relation:type,beneficiary:a.favors,use});
  }
  return links;
}
export function bindInterpretation(facts,link){
  const exact=possibleLinks(facts).find(candidate=>Object.keys(candidate).length===Object.keys(link||{}).length&&
    Object.entries(candidate).every(([k,v])=>link[k]===v));
  if(!exact)return null;
  const proof=[exact.primary,exact.secondary].map(id=>{
    const {importance,uses,...fact}=facts.find(f=>f.id===id);
    return fact;
  });
  return {version:1,link:exact,proof};
}
// One selectable ID denotes the whole relationship, including its use,
// beneficiary and optional practical question. IDs are scoped to this menu.
export function interpretationChoices(facts,context={}){
  const legal=possibleLinks(facts);
  const top=Math.max(...facts.filter(f=>f.uses.length&&f.favors).map(f=>f.importance));
  const links=legal.filter(l=>facts.find(f=>f.id===l.primary).importance===top||l.relation==='check_rating');
  // When an unpriced shortlist already has aligned benefits, a generic
  // reordering says nothing new. Offer each practical question once.
  const aligned=!facts.some(f=>f.id==='price')&&alignedEvidence(facts,context);
  const anchor=aligned&&links.find(l=>l.relation==='combined_benefit'&&
    [l.primary,l.secondary].includes('capacity')&&[l.primary,l.secondary].some(k=>['playback','streamed'].includes(k)));
  const frames=anchor?Object.keys(contextFrames(context,aligned)):[];
  const choices=frames.length?frames.map(focus=>({link:anchor,focus})):links.map(link=>({link}));
  // Keep the prompt bounded even with several valid uses per comparison.
  return choices.slice(0,48).map((c,i)=>({id:'P'+(i+1),...c}));
}
export function bindChoice(facts,context,selection){
  const choice=interpretationChoices(facts,context).find(x=>x.id===selection);
  if(!choice)return null;
  const bound=bindInterpretation(facts,choice.link);
  if(!bound||!choice.focus)return bound;
  const frame=contextFrames(context)[choice.focus];
  return frame?{...bound,version:2,focus:choice.focus,frame}:null;
}
// Rebuild from the visible evidence on every edit or reopen. A link
// attached to an old offer, conflicting source or disabled priority expires.
export function currentInterpretation(r,s,result,facts=comparedFacts(r,s),context){
  const saved=r.interpretation;
  if(![1,2].includes(saved?.version)||r.highStakes||result.ranked.some(o=>o.state!=='Eligible'))return null;
  const checked=bindInterpretation(facts,saved.link);
  if(!checked||JSON.stringify(checked.proof)!==JSON.stringify(saved.proof))return null;
  const best=facts.find(f=>f.favors&&f.id!=='price');
  if(best&&facts.find(f=>f.id===saved.link.primary).importance<best.importance&&
    !(saved.link.relation==='check_rating'&&best.id==='endurance'))return null;
  if(saved.version===2){
    const evidence=context||decisionContext(r,s);
    const aligned=alignedEvidence(facts,evidence);
    if(!aligned||facts.some(f=>f.id==='price'))return null;
    const frames=contextFrames(evidence,aligned);
    if(!Object.hasOwn(frames,saved.focus)||JSON.stringify(frames[saved.focus])!==JSON.stringify(saved.frame))return null;
    return {...checked.link,focus:saved.focus};
  }
  return checked.link;
}
