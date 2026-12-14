import {score, costEstimate, priceKey} from './scoring.js';
import {criterionInfo, matchingBasis, mixedDecision, practicalGap} from './criteria.js';
import {metrics} from './domain.js';
import {validateClaim} from './evidence.js';
import {marketSources} from './market.js';

const usd=n=>n.toLocaleString('en-US',{style:'currency',currency:'USD',minimumFractionDigits:0,maximumFractionDigits:2});
const uses={
  playback:'On long trips with downloaded videos, that could give you more room between charges. It says little about a day of calls and browsing.',
  streamed:'For frequent streaming away from outlets, this could give you more room between charges. Signal strength and brightness can change the result.',
  listening:'For long listening sessions, check whether either rating covers your usual stretch without a charging break.',
  web:'If you work away from outlets, compare the rating with your longest session. Heavy apps can drain power faster.',
  video:'For long video sessions away from an outlet, the higher rating may help. It cannot predict heavy workloads.',
  capacity:'Large games and offline videos need room. If your files already fit comfortably, extra space alone is a weak reason to pay more.',
  ram:'Running several demanding apps together can make extra memory useful. Check the requirements of your heaviest app first.',
  ssd:'Local projects and large files can fill a smaller drive. Check the configuration in the offer before paying for extra storage.',
  grams:'If you carry it all day, less weight may matter. Try it in hand before paying more for that difference.',
  weight:'If you walk between classes or meetings, the lighter device reduces what you carry. Include the charger in your own check.',
  area:'For a shared home or home office, check the floor plan. Extra space may be in hallways rather than usable rooms.',
  commute:'On a regular commute, even a short saving repeats on every trip. Check the route at your normal departure time.',
  term:'If your plans might change, a shorter commitment reduces the time you are locked in. Check cancellation fees too.',
  time:'If you repeat this task often, the time saved adds up. Check that both estimates include setup.',
  refresh:'Fast scrolling and supported games may look smoother. For reading still pages there is less reason to pay extra.'
};

// Keep interpretation separate from evidence and never write to the score or saved rows.
export function guidance(r,s,result=score(r,s)){
  if(r.highStakes)return [];
  const lines=[];
  const add=(text,refs=[])=>lines.push({text,refs:[...new Set(refs)]});
  const blocked=result.ranked.filter(x=>['Over budget','Requirement unmet'].includes(x.state));
  const open=r.options.filter(o=>!blocked.some(x=>x.id===o.id));
  const goals=r.context||'';
  const budget=Number.isFinite(s.budget)?usd(s.budget):'';
  const mixed=mixedDecision(r).combinedCosts;
  const eligibleSources=new Set(marketSources(r.sources,r.profile).map(s=>s.id));
  const costKey=priceKey(r.profile);
  const conflict=Object.keys(r.rows).find(k=>s.weights[k]>0&&open.some(o=>r.rows[k][o.id]?.status==='Conflict'));
  const pending=result.ranked.some(x=>open.some(o=>o.id===x.id)&&x.state!=='Eligible');
  const claim=(k,o)=>{
    const cell=r.rows[k]?.[o.id];
    if(!Number.isFinite(cell?.value)||['Conflict','User-provided','Unknown'].includes(cell.status))return;
    return cell.claims?.find(c=>c.optionId===o.id&&c.key===k&&c.value===cell.value&&validateClaim(c,r.sources));
  };
  if(blocked.length)add(blocked.map(x=>x.name+' is ruled out by '+x.issues.filter(i=>['Over budget','Requirement unmet'].includes(i.state)).map(i=>i.label==='Budget'?'the '+budget+' limit':i.label.toLowerCase()).join(' and ')+'.').join(' '));
  if(!open.length){add('Look for another option that meets your limits before comparing benefits.');return lines;}
  if(conflict)add('Sources disagree on '+metrics[conflict].label.toLowerCase()+'. Check the original terms and dates before using it.');
  if(open.length===1)add(open[0].name+' is the only option left to check. '+(pending?'Confirm its outstanding requirements first.':'Check that its benefits justify the cost.'));

  let lead,leadKey,leadRefs;
  if(open.length===2){
    const [a,b]=open;
    const keys=Object.keys(uses).filter(k=>s.weights[k]>0&&!result.measured?.[k]&&result.comparable.includes(k)&&matchingBasis(r,s,k)&&
      !(r.profile==='laptop'&&['ram','ssd'].includes(k))&&claim(k,a)&&claim(k,b)).sort((x,y)=>s.weights[y]-s.weights[x]);
    for(const k of keys){
      const x=r.rows[k][a.id].value,y=r.rows[k][b.id].value;
      if(!practicalGap(k,x,y))continue;
      const best=(x-y)*metrics[k].direction>0?a:b;
      if(lead===best)continue;
      const rating=['playback','streamed','web','video','listening'].includes(k);
      const difference=Number(Math.abs(x-y).toFixed(2))+' '+metrics[k].unit;
      const explanation=rating?'The rated gap is '+difference+'. '+uses[k]:uses[k];
      add((lead?'The trade-off is that ':pending?'If both meet your limits, ':'')+best.name+' has the '+(metrics[k].direction>0?'higher':'lower')+' '+metrics[k].label.toLowerCase()+' figure. '+explanation,[claim(k,a).sourceId,claim(k,b).sourceId]);
      if(lead)break;
      lead=best;leadKey=k;leadRefs=[claim(k,a).sourceId,claim(k,b).sourceId];
    }
    if(!lead&&keys.length)add('The shared measures for these priorities are tied or too close to justify a premium on their own.',open.map(o=>claim(keys[0],o).sourceId));
    const totals=open.map(o=>costEstimate(r,s,o.id));
    if(totals.every(t=>Number.isFinite(t?.total)&&!t.omitted?.length)&&matchingBasis(r,s,'total',open)){
      const gap=Math.round((totals[0].total-totals[1].total)*100)/100;
      const high=gap>0?a:b,low=gap>0?b:a;
      const months=totals[0].months;
      const basis=mixed?s.compareTotals:matchingBasis(r,s,costKey);
      const scenario=mixed||result.assumed||['extraMonthly','extraUpfront','scenarioMonthly','scenarioUpfront'].some(k=>Object.values(s[k]||{}).some(Number.isFinite));
      const label=scenario?'Your scenario':'Estimated costs';
      const refs=open.flatMap(o=>[...new Set([costKey,'upfront','monthly','trip'])].flatMap(k=>{
        const override=mixed?({monthly:'scenarioMonthly',upfront:'scenarioUpfront',trip:'scenarioPerTrip'})[k]:
          k===costKey?'assumedPrices':k==='upfront'?'scenarioUpfront':'scenarioMonthly';
        return Number.isFinite(s[override]?.[o.id])?[]:claim(k,o)?.sourceId||[];
      }));
      const trade=lead===high?'Would the difference in '+metrics[leadKey].label.toLowerCase()+' be worth that to you? If not, consider '+low.name+' if it meets your needs.':
        lead===low?low.name+' also leads on the first difference above. Check the other priorities before deciding.':
        'What extra benefit would you need to justify that cost?';
      add(label+' over '+months+' months. '+(gap?high.name+' costs '+usd(Math.abs(gap))+' more, averaging '+usd(Math.abs(gap)/months)+' extra per month. ':'The totals are equal. ')+
        (!basis?'Confirm equivalent terms in What-if before judging value.':gap?trade:'Use your most important non-price priority to decide.'),[...refs,...(leadRefs||[])]);
    }else if(lead&&!mixed&&s.weights[costKey]>0&&leadRefs.every(id=>eligibleSources.has(id))){
      const other=lead===a?b:a;
      add('At equal cost and with all requirements met, '+lead.name+' has the edge on that priority. If it matters little in daily use, a lower quote for '+other.name+' could change the choice.',leadRefs);
    }
  }
  const notes=(r.evidenceNotes||[]).filter(n=>open.some(o=>o.id===n.optionId)&&typeof n?.quote==='string'&&n.quote.trim()&&r.sources.some(x=>x.id===n.sourceId&&x.optionId===n.optionId&&x.excerpt.includes(n.quote)));
  const selected=rx=>open.map(o=>notes.find(n=>n.optionId===o.id&&rx.test(n.quote))).filter(Boolean);
  const refs=list=>list.map(n=>n.sourceId);
  const name=n=>open.find(o=>o.id===n.optionId).name;
  if(r.profile==='housing'){
    const rents=selected(/\$[\d,]+.*(?:rent|apartment|month)|(?:rent|apartment).*\$[\d,]+/i);
    if(rents.length&&(s.weights.rent>0||budget)&&!result.comparable.includes('rent'))add('Reported prices for '+rents.map(name).join(' and ')+' may cover different living arrangements. Check whether the amount covers your intended occupancy before deciding if it fits '+(budget?'your '+budget+' rent limit':'your budget')+'.',refs(rents));
    if(s.weights.commute>=4&&budget&&open.length>1&&pending)add('If both quotes fit your limit, time the commute from each entrance. A shorter daily trip may be worth a higher rent only if the extra fees also fit.');
    if(pending||!result.comparable.includes('rent'))add('Ask each property for base rent per person, required fees and availability for the same lease dates and occupancy.'+(/quiet|study/i.test(goals)?' For quiet study, visit during the hours you usually work.':''));
  }else if(r.profile==='transport'){
    const fuel=selected(/\bmpg\b|miles per gallon/i)[0],fare=selected(/fare|tips/i)[0];
    if(fuel)add(name(fuel)+' — reported fuel economy only helps estimate fuel use. Include mileage, insurance and parking before comparing ownership with individual rides.',refs([fuel]));
    if(fare)add(name(fare)+' — check what the fare estimate includes. A small omitted charge repeats with every ride.',refs([fare]));
    if(mixed&&fuel&&fare&&fuel.optionId!==fare.optionId&&!open.every(o=>costEstimate(r,s,o.id)))add('With occasional trips, paying per ride avoids spreading ownership costs over very few journeys. With frequent trips, check whether fare savings would cover those fixed costs.');
    if(mixed&&s.tripsPerMonth>0&&open.length===2){
      const [a,b]=open.map(o=>costEstimate(r,s,o.id));
      if(a&&b){
        const delta=a.components.perTrip-b.components.perTrip;
        const fixed=(a.components.upfront-b.components.upfront)/a.months+a.components.monthly-b.components.monthly;
        const crossing=-fixed/delta;
        if(Number.isFinite(crossing)&&crossing>0&&crossing<=10000){
          const moreTrips=open[delta>0?1:0],fewerTrips=open[delta>0?0:1];
          add('In your scenario the costs cross at about '+Number(crossing.toPrecision(3))+' trips per month. Below that, '+fewerTrips.name+' costs less. Above it, '+moreTrips.name+' costs less. This assumes a constant cost per trip.');
        }
      }
    }
    add('Compare the same route at your usual departure time. '+(s.tripsPerMonth>0?'At '+s.tripsPerMonth+' trips per month, a $1 change per ride changes monthly spending by '+usd(s.tripsPerMonth)+'.':'Enter your trip count and each cost in What-if. Try fewer trips to see how fixed costs affect the choice.'));
  }else if(r.profile==='laptop'&&pending){
    for(const o of open)for(const k of ['ssd','ram']){
      const min=s.limits?.[k],c=claim(k,o);
      if(c&&min?.operator==='min'&&c.value<min.value)add(o.name+' lists '+c.value+' GB of '+k.toUpperCase()+' as standard. Your '+min.value+' GB minimum needs a different configuration. Check its own price.',[c.sourceId]);
    }
    add('Get an exact offer showing RAM, SSD and price'+(budget?' within '+budget:'')+'.'+(/coding|software|course/i.test(goals)?' Check that your required software runs on that version before buying.':''));
  }else{
    if(!lead&&notes.length&&!lines.length){
      const topic=selected(/maintenance|reliability|comfort|cancellation|fees|compatibility|support/i)[0];
      if(topic)add('Check the report about '+topic.quote.match(/maintenance|reliability|comfort|cancellation|fees|compatibility|support/i)[0].toLowerCase()+' for '+name(topic)+'. Ask whether it applies to your situation before treating it as a reason to choose.',refs([topic]));
    }
    if(pending)add('Confirm the outstanding limits in Your priorities'+(budget?' and check the '+budget+' budget against the exact offer':'')+' before choosing.');
    if(s.weights[costKey]>0&&!result.comparable.includes(costKey)&&!mixed)add(r.profile==='service'?'Request quotes for the same plan coverage, fees and billing period.':'Get current prices on equivalent terms and test the difference in What-if.');
    if(result.missing.includes('performance')&&s.weights.performance>=4)add('Compare the same '+(/gaming/i.test(goals)?'game at matching settings':/editing/i.test(goals)?'editing task':'everyday task')+' on both before paying extra for speed.');
    if(/upgrad|already own/i.test(goals))add('If your current option still meets your needs, compare the cost of keeping it with the benefit you would actually use.');
  }
  if(!pending&&!conflict&&result.criticalMissing.length&&!lines.length)add('Check '+criterionInfo(result.criticalMissing[0],s).label+' on the same terms for each option before deciding.');
  if(!lines.length&&result.missing.length)add('Check '+criterionInfo(result.missing[0],s).label.toLowerCase()+' on the same terms for each option.');
  return lines;
}
