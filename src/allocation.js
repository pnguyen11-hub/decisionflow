import {ambiguous,criteriaFor,typeFor} from '../public/lib/domain.js';
import {mixedDecision} from '../public/lib/criteria.js';
import {decisionEvidence} from '../public/lib/decision-evidence.js';
import {matchesTopic,searchTerms,topicLabel} from '../public/lib/factor-topics.js';
import {replayFindings} from '../public/lib/observations.js';
import {relevantBenchmarkGroups} from '../public/lib/performance.js';
import {checkedBenchmarkGroups} from '../public/lib/benchmarks.js';
import {brands,storageSizes,focusFor,independentDomains,purchaseProfiles,researchTopics,searchPlan,specAlternative} from '../public/lib/research-plan.js';
import {sharedCapacities} from '../public/lib/evidence.js';

const costKeys=['price','rent','monthly','trip','upfront','deposit'];
const quote=o=>'"'+o.name.replaceAll('"','')+'"';
const termsFor=topics=>topics.slice(0,2).map(searchTerms).join(' ');
const useCases={
  daily:'everyday performance browsing benchmark',battery:'battery rundown mixed use same brightness',
  gaming:'gaming FPS same graphics settings',creative:'video export same project codec time',
  productivity:'productivity workload test',audio:'noise cancellation microphone listening test',
  display:'display brightness refresh rate test',network:'download upload latency service test',
  commute:'travel time wait parking delays'
};
const ownerTerms={housing:'resident maintenance noise lease fees',transport:'commute delays wait parking costs',
  service:'customer support outages plan limits',general:'practical experience drawbacks'};

// Each alternative has its own approved query and cache key. Only one can
// consume the recovery slot for an option. A search hint is never an offer.
function offerJobs(job,profile){
  if(!purchaseProfiles.has(profile)||!['price','price followup'].includes(job.stage))return [job];
  const first=job.stage==='price',name=job.option.name;
  const wanted=job.purchaseCondition==='new';
  const manufacturer=brands.find(([rx])=>rx.test(name))?.[1];
  const hint=job.option.url?[new URL(job.option.url).hostname]:[];
  const stores=wanted&&['phone','tablet','headphones'].includes(profile)?
    (first?[manufacturer,'www.bestbuy.com','www.bhphotovideo.com','www.target.com']:
      ['www.walmart.com','www.newegg.com','www.amazon.com','www.costco.com']):job.domains;
  const device=['phone','tablet'].includes(profile);
  const query=wanted&&device?quote(job.option)+(profile==='phone'?' unlocked':'')+
    (first?' new buy price in stock':' new available full price one-time purchase'):
    job.query.replace(/ "add to cart" SKU$/,'')+' product details';
  const base={...job,query,domains:[...new Set([...hint,...stores.filter(Boolean)])],
    exactModel:/\d/.test(name)&&name.length<=60,country:'united states',offerSearch:true};
  if(!device||/\d\s*(?:GB|TB)\b/i.test(name))return [base];
  return [base,...storageSizes.map(size=>({...base,size,query:query+' '+size+'GB'}))];
}

// SearchPlan still defines the hard allowance. These are alternatives for
// its slots, never extra authorizations. Only exact public names and static
// terms enter the queries. Keep all old query shapes available for replay.
export function researchChoices(options,profile,interests,seed){
  if(options.length!==2||options.some(o=>ambiguous(o.name))||
    !seed.some(j=>j.stage==='specifications')||!seed.some(j=>['review','owner','price'].includes(j.stage)))return null;
  const retail=purchaseProfiles.has(profile);
  const mixed=mixedDecision({options,profile});
  const direct=(retail||profile==='service')&&!mixed.crossType&&!mixed.differentTravel;
  const topics=researchTopics(interests.topics);
  const focused=topics.filter(t=>!['ownership','fees','lease','apps','support','quota'].includes(t));
  // Give owners a separate query about their everyday experience.
  // Only fixed topic labels are allowed here, never user-supplied wording.
  const experiences=retail?focused.slice(0,4).map(t=>({endurance:'battery',smoothness:'display',charging:'charging',camera:'camera'})[t]||topicLabel(t)).join(' '):termsFor(focused);
  const previousTerms=retail?focused.slice(0,4).map(topicLabel).join(' '):termsFor(focused);
  const focus=focusFor(profile,interests.performanceFocus);
  const task=profile==='headphones'&&focused.includes('fit')?'movement stability test':useCases[focus]||useCases.daily;
  const pair=options.map(quote).join(' vs ');
  const jobs=seed.map(j=>({...j}));
  const add=(stage,option,query,domains=[],extra={})=>{
    if(query.length<=400)jobs.push({stage,option,query,domains,priorityKeys:interests.priorityKeys,...extra});
  };
  if(direct&&interests.review){
    const goal=profile==='service'&&focus!=='network'?'plan limitations':task;
    const covered={battery:['endurance'],creative:['export'],display:['sunlight'],audio:['noise','mic'],network:['internet']};
    const details=focused.filter(t=>!covered[focus]?.includes(t));
    add('direct comparison',options[0],pair+' independent comparison '+goal+
      (details.length?' '+termsFor(details):''),retail?independentDomains:[],{shared:true,performanceFocus:focus});
  }
  if(direct&&interests.owner){
    const fallback=ownerTerms[profile]||'long term use problems';
    add('shared experiences',options[0],pair+' owner experience '+(experiences||fallback),['reddit.com'],
      {shared:true,previousQuery:pair+' firsthand '+(previousTerms||fallback)});
  }
  for(const o of options){
    const name=quote(o);
    const fallback=specAlternative({stage:'owner',option:o},profile);
    if(fallback)jobs.push(fallback);
    const relevant=mixed.crossType&&purchaseProfiles.has(typeFor(o.name))?focused.filter(t=>!['schedule','learning'].includes(t)):focused;
    if(interests.review&&relevant.length){
      const priority=relevant.length>2?[relevant[0],relevant.at(-1)]:relevant;
      const goal=termsFor(priority);
      add('priority review',o,name+' '+goal+' independent review measured limitations',retail?independentDomains:[],{topics:priority});
    }
    if(interests.owner&&(focused.length||ownerTerms[profile])){
      const topic=retail?experiences.split(' ').slice(0,2).join(' '):ownerTerms[profile]||experiences;
      const community=roleForums(o.name);
      add('firsthand experience',o,name+' after months of use '+topic+' problems', ['reddit.com',...community],
        {exactModel:retail&&/\d/.test(o.name)&&o.name.length<=60,previousQuery:name+' '+(previousTerms||ownerTerms[profile])+' firsthand problems'});
    }
    if(interests.price){
      const backup=searchPlan(options,profile,{...interests,price:true,owner:false,review:true,battery:false})
        .find(j=>j.option.id===o.id&&j.stage==='price followup');
      if(backup)jobs.push(backup);
      else if(!retail){
        const goal=profile==='housing'?'available unit lease dates occupancy per person required monthly fees':
          profile==='service'?'plan seats recurring cost setup fees billing period':
          profile==='transport'?(/\b(?:ride|taxi|uber|lyft|bus)\b/i.test(o.name)?'one way fare route fees pickup time':'ownership total cost fuel maintenance parking'):
          'total cost recurring fees time commitment';
        add('cost recovery',o,name+' '+goal+' current USD',o.url?[new URL(o.url).hostname]:[]);
      }
    }
  }
  return [...new Map(jobs.flatMap(j=>offerJobs(j,profile)).map(j=>[j.query.toLowerCase(),j])).values()];
}

function roleForums(name){
  const root=brands.find(([rx])=>rx.test(name))?.[1];
  return ({'apple.com':['forums.macrumors.com','discussions.apple.com'],'samsung.com':['us.community.samsung.com'],
    'lenovo.com':['community.lenovo.com'],'microsoft.com':['answers.microsoft.com']})[root]||[];
}

const countKnown=(keys,rows,o)=>keys.filter(k=>Number.isFinite(rows[k]?.[o.id]?.value)).length;
const category=(sources,o,kind)=>sources.some(s=>s.optionId===o.id&&s.category===kind&&!s.localIdentity?.contextOnly);

// Re-evaluate only after processing earlier evidence. Scores here order
// research work only. They are never user ratings or option scores.
export function nextResearch({jobs,options,profile,interests,sources,rows,targets=[],attempted=[]}){
  const retail=purchaseProfiles.has(profile);
  const topics=researchTopics(interests.topics);
  const keys=criteriaFor(profile,options.map(o=>o.name));
  const specs=keys.filter(k=>!costKeys.includes(k));
  const prices=keys.filter(k=>costKeys.includes(k)&&k!=='deposit');
  const exact=options.map(o=>rows.price?.[o.id]);
  const basisMismatch=retail&&exact.every(c=>Number.isFinite(c?.value))&&
    (new Set(exact.map(c=>c.priceBasis)).size!==1||exact.some(c=>!c.priceBasis||c.priceBasis.includes('grade unspecified')));
  const essential=interests.essentialPrice||prices.some(k=>interests.priorityKeys?.includes(k))||
    Object.keys(interests.purchaseTarget||{}).length>0;
  const findings=replayFindings(sources);
  const pairedTests=checkedBenchmarkGroups(sources);
  const report={options,profile,sources,rows,pairedTests,insightInterests:interests};
  const readings=decisionEvidence(report);
  const matched=relevantBenchmarkGroups(report,interests).length>0;
  const priorityGap=(o,requested=topics)=>readings.some(f=>requested.includes(f.topic)&&
    (['Conflicting results','Conditions not matched'].includes(f.status)||
      !f.records.some(m=>m.optionId===o.id&&!m.related&&m.kind!=='Owner experience')));
  const ownerMissing=o=>!findings.some(f=>f.optionId===o.id&&f.kind==='Owner experience'&&
    (!topics.length||topics.some(t=>matchesTopic(t,f.quote))));
  const hasReview=o=>findings.some(f=>f.optionId===o.id&&f.kind!=='Owner experience');
  const tried=(stage,o)=>attempted.some(j=>j.stage===stage&&(!o||j.option.id===o.id));
  const failedOwners=tried('shared experiences')&&options.every(ownerMissing)&&jobs.some(j=>j.stage==='firsthand experience');
  const sizes=retail?sharedCapacities(options,rows,sources):[];
  const shared=sizes[0];
  const offerSize=o=>{
    const cell=rows.price?.[o.id];
    if(!Number.isFinite(cell?.value)||!['Strong','Moderate'].includes(cell.status))return;
    const gb=Number(cell.priceBasis?.match(/ · (\d+) GB · /)?.[1]);
    return storageSizes.includes(gb)?gb:undefined;
  };
  const hasOffer=o=>!!rows.price?.[o.id]?.priceBasis&&Number.isFinite(rows.price[o.id].value);
  const candidates=[];
  for(const j of jobs){
    const o=j.option;
    const other=options.find(x=>x.id!==o.id);
    if(j.offerSearch){
      if(attempted.some(a=>a.offerSearch&&a.stage===j.stage&&a.option.id===o.id))continue;
      // Search the same storage tier from the outset when both official
      // lists support it. A verified offer can narrow the other search.
      const available=offerSize(other);
      const target=sizes.length&&!sizes.includes(available)?shared:available;
      if(j.size!==target&&jobs.some(x=>x.stage===j.stage&&x.option.id===o.id&&x.size===target))continue;
    }
    const known=countKnown(specs,rows,o);
    const official=category(sources,o,'Official')||category(sources,o,'Provided website');
    const important=specs.some(k=>interests.priorityKeys?.includes(k)&&!Number.isFinite(rows[k]?.[o.id]?.value));
    const enough=specs.length&&known>=Math.ceil(specs.length*.75)&&!important;
    const missingCost=prices.some(k=>!Number.isFinite(rows[k]?.[o.id]?.value))||basisMismatch||
      retail&&rows.price?.[o.id]?.priceBasis?.includes('grade unspecified');
    const needsReview=priorityGap(o)||!matched&&!hasReview(o);
    let utility=0;
    switch(j.stage){
      case 'specifications':
        if(!enough||!retail&&!official)utility=120;
        break;
      case 'price':
        if(missingCost)utility=essential?110:94;
        break;
      case 'direct comparison':
        if(!matched||options.some(a=>priorityGap(a)))utility=100;
        break;
      case 'specification discovery':
        if(!enough&&(!official||!known||important))utility=(!known||important)?93:66;
        break;
      case 'price followup':case 'cost recovery':{
        if(j.offerSearch){
          // With one good offer, completing the pair is more valuable than
          // another general review. Avoid chasing a mismatched pair twice.
          if(missingCost&&tried('price',o)&&hasOffer(other)&&essential){
            utility=hasOffer(o)?(shared&&offerSize(o)===shared?72:90):99;
            break;
          }
        }
        if(missingCost&&tried('price',o))utility=(essential?85:54)+(countKnown(prices,rows,o)===0?2:0)-
          (tried('price followup')||tried('cost recovery')?12:0);
        break;
      }
      case 'shared experiences':
        if(options.every(ownerMissing))utility=88;
        break;
      case 'priority review':
        if(priorityGap(o,j.topics))utility=76+Number(!hasReview(o))+(!retail&&!tried('priority review')?13:0);
        break;
      case 'battery review':
        if(!relevantBenchmarkGroups(report,{performanceFocus:'battery'}).length)utility=76;
        break;
      case 'review':
        // An unrelated CPU proxy cannot fill an everyday endurance gap.
        if(j.performanceFocus==='daily'&&/Geekbench/i.test(j.query)&&
          (interests.battery||topics.some(t=>['endurance','charging','smoothness','camera'].includes(t))))break;
        if(!matched&&(needsReview||j.performance))utility=tried('priority review',o)?48:71;
        break;
      case 'firsthand experience':case 'owner':
        if(ownerMissing(o)&&!tried('firsthand experience',o)&&!tried('owner',o))
          utility=(failedOwners&&!tried('firsthand experience')?81+Number(!category(sources,o,'Community')):
            tried('shared experiences')?47:!retail?88:74)+Number(j.stage==='firsthand experience');
        break;
      case 'missing evidence':
        if(!enough&&!tried('specification discovery',o))utility=important?75:45;
        break;
    }
    if(utility)candidates.push({utility,job:j});
  }
  if(targets.length){
    const cost=targets.some(t=>t.missing.some(k=>prices.includes(k)));
    const priority=targets.some(t=>t.prioritized);
    const shared=new Set(targets.map(t=>t.url)).size<targets.length;
    candidates.push({utility:cost&&essential?106:priority?96:shared?90:68,targets});
  }
  return candidates.sort((a,b)=>b.utility-a.utility)[0];
}
