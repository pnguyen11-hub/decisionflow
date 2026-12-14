import {matchingBasis,mixedDecision} from './criteria.js';
import {priceKey,costEstimate,valueFor} from './scoring.js';
import {validateClaim,freshPriceClaim} from './evidence.js';
import {marketSources} from './market.js';
import {retailOffer,electronicOfferSource} from './offers.js';

export const dollars=value=>value.toLocaleString('en-US',{style:'currency',currency:'USD',minimumFractionDigits:Number.isInteger(value)?0:2,maximumFractionDigits:2});
const cents=value=>Math.round(100*value)/100;
const has=(record,id)=>Number.isFinite(record?.[id]);
const quantity=value=>Number(value.toFixed(2));

// Price, recurring charges and the chosen horizon all come from the same
// local calculator as the score. Never infer a missing base cost or fare.
export function scenario(r,s){
  const mixed=mixedDecision(r).combinedCosts,primary=priceKey(r.profile);
  const recurring=['rent','monthly'].includes(primary);
  const totals=r.options.map(o=>costEstimate(r,s,o.id));
  const complete=totals.every(t=>Number.isFinite(t?.total)&&!t.omitted?.length);
  const inputs=mixed?{upfront:'scenarioUpfront',price:'scenarioUpfront',monthly:'scenarioMonthly',trip:'scenarioPerTrip'}:
    {[primary]:'assumedPrices',[recurring?'upfront':'monthly']:recurring?'scenarioUpfront':'scenarioMonthly'};
  const refs=new Set();
  const sources=marketSources(r.sources,r.profile);
  let assumed=mixed||r.mode==='documents',unverified=false;
  for(const {id,name} of r.options){
    for(const [key,override] of Object.entries(inputs)){
      if(has(s[override],id)){assumed=true;continue;}
      if(mixed&&key==='price'&&Number.isFinite(r.rows.upfront?.[id]?.value))continue;
      const cell=r.rows[key]?.[id];
      if(!Number.isFinite(cell?.value))continue;
      if(cell.status==='User-provided'||cell.status==='Sample evidence')assumed=true;
      const claim=cell.claims?.find(c=>{
        if(c.key!==key||c.optionId!==id||c.value!==cell.value||!validateClaim(c,sources))return false;
        const src=sources.find(x=>x.id===c.sourceId&&x.optionId===id);
        if(!src||src.model&&src.model!==name)return false;
        if(r.mode!=='live'||cell.status==='User-provided')return true;
        if(key==='price'&&(cell.priceBasis||electronicOfferSource(src)))
          return cell.priceBasis&&retailOffer(c.quote,src)?.basis===cell.priceBasis&&freshPriceClaim(c,src,r.date);
        const elapsed=Date.parse(r.date)-Date.parse(src.published);
        return elapsed>=0&&elapsed<=90*86400000;
      });
      if(cell.status==='Conflict')unverified=true;
      if(claim)refs.add(claim.sourceId);
      else if(r.mode==='live')unverified=true;
    }
    if(['extraUpfront','extraMonthly','adjustments'].some(k=>s[k]?.[id]))assumed=true;
  }
  const compatible=!unverified&&matchingBasis(r,s,'total')&&
    (mixed||matchingBasis(r,s,primary)||s.compareTotals&&matchingBasis(r,{...s,comparable:{...s.comparable,[primary]:true}},primary));
  const label=r.mode==='demo'?'In this example':assumed?'In your scenario':'At the cited amounts';
  const result={label,assumed,compatible,complete,totals,refs:[...refs]};
  if(r.options.length!==2||!complete||!compatible)return result;
  const [a,b]=totals,months=a.months;
  const diff=cents(a.total-b.total),gap=Math.abs(diff);
  const high=r.options[diff>0?0:1],low=r.options[diff>0?1:0];
  const rate=gap/months;
  const text=label+' over '+months+' '+(months===1?'month':'months')+', '+(gap?
    high.name+' costs '+dollars(gap)+' more than '+low.name+' ('+(rate<.005?'under $0.01':dollars(rate))+' per month on average).':
    'the totals are equal.');
  // Crossover is descriptive. It never changes eligibility or a score.
  let change='';
  if(mixed&&r.profile==='transport'){
    const extra=a.components.perTrip-b.components.perTrip;
    const fixed=(a.components.upfront-b.components.upfront)/months+a.components.monthly-b.components.monthly;
    const cross=-fixed/extra;
    if(Number.isFinite(cross)&&cross>=.01&&cross<=10000){
      change='At constant fares and costs, the totals cross at about '+quantity(cross)+' one-way trips per month. Below that, '+
        r.options[extra>0?0:1].name+' costs less. Above it, '+r.options[extra>0?1:0].name+' costs less.';
    }
  }else if(mixed||recurring||Object.hasOwn(r.rows,'monthly')||r.options.some(o=>s.extraMonthly?.[o.id])){
    const fixed=r.options.map((o,i)=>mixed?totals[i].components.upfront:
      (recurring?s.scenarioUpfront?.[o.id]??r.rows.upfront?.[o.id]?.value??0:valueFor(r,s,primary,o.id))+(s.extraUpfront?.[o.id]||0));
    const start=cents(fixed[0]-fixed[1]),monthly=(diff-start)/months,cross=-start/monthly;
    if(Number.isFinite(cross)&&cross>=.01&&cross<=120){
      change='At those rates, '+r.options[start>0?0:1].name+' recovers its higher upfront cost after about '+
        quantity(cross)+' months. Check the minimum term before relying on a shorter period.';
    }
  }
  const terms=r.options.map(o=>r.rows.term?.[o.id]||r.rows.lease?.[o.id]).filter(c=>c?.value>months);
  const commitment=terms.length?'The period shown is shorter than a listed commitment. Check what would still be due after month '+months+' before treating the difference as savings.':'';
  const termRefs=terms.flatMap(c=>c.claims?.filter(m=>validateClaim(m,sources)).map(m=>m.sourceId)||[]);
  return {...result,text,change,high,low,gap,months,commitment,termRefs};
}
