import { ambiguous, criteriaFor, typeFor } from './domain.js';
import { mixedDecision } from './criteria.js';
import {topicKeys,topicFor} from './factor-topics.js';

// The browser sends only a bounded vocabulary. Validate it again at the
// Worker boundary. Never transmit free-text priorities, goals or a budget.
export function researchTopics(raw){
  return Array.isArray(raw)?[...new Set(raw.filter(k=>topicKeys.includes(k)))].slice(0,6):[];
}
export function planInterests(plan,preferences,profile){
  const weights=plan.weights;
  const active=plan.factors.filter(f=>f.weight>=3).sort((a,b)=>b.weight-a.weight);
  const topics=researchTopics([...active,...plan.checks.filter(f=>weights[f.key]>0)].map(f=>topicFor(f.label)));
  const priorityKeys=active.filter(f=>f.weight>=4&&(Object.hasOwn(specPriority,f.key)||f.key==='thunderbolt')).map(f=>f.key);
  if(weights.price>=4)priorityKeys.unshift('price');
  const price=preferences.price||['price','rent','monthly','total'].some(k=>weights[k]>=4)||
    active.some(f=>f.pending)&&['price','rent','monthly','total'].some(k=>weights[k]>=3)||
    Object.keys(preferences.purchaseTarget||{}).length>0;
  const review=preferences.review||weights.performance>=4||weights.batteryTest>=4||
    topics.some(t=>!['ownership','lease','fees','quota','support','apps','features'].includes(t));
  const owner=preferences.owner||topics.some(t=>['quiet','maintenance','comfort','fit','reliability','arrival','uptime','ease'].includes(t));
  const battery=preferences.battery||weights.batteryTest>=4||profile==='laptop'&&['web','video'].some(k=>weights[k]>=4);
  const focus=battery&&!weights.performance&&(!preferences.performanceFocus||preferences.performanceFocus==='daily')?'battery':preferences.performanceFocus;
  return {...preferences,performanceFocus:focusFor(profile,focus),price,review:review||battery,owner,battery,topics,priorityKeys,
    essentialPrice:price&&(preferences.essentialPrice||['price','rent','monthly','total'].some(k=>weights[k]>=4)||Object.keys(preferences.purchaseTarget||{}).length>0)};
}
export const brands = [
  [/macbook|iphone|ipad|airpods|apple watch/i, 'apple.com'],
  [/thinkpad|lenovo/i, 'lenovo.com'],
  [/dell|latitude|inspiron|\bxps\b/i, 'dell.com'],
  [/\bhp\b|elitebook|probook|pavilion/i, 'hp.com'],
  [/asus|zenbook|vivobook|rog zephyrus/i, 'asus.com'],
  [/acer|aspire/i, 'acer.com'],
  [/pixel|google one/i, 'google.com'],
  [/samsung|galaxy/i, 'samsung.com'],
  [/surface|microsoft 365/i, 'microsoft.com'],
  [/gonzaga/i, 'gonzaga.edu'],
  [/\buber\b/i, 'uber.com'],
  [/\blyft\b/i, 'lyft.com']
];
export function previousPlan(options, profile) {
  const topics = {
    phone:
      'official technical specifications diagonal display weight base storage main camera video playback',
    tablet: 'display size internal storage weight battery web browsing specifications',
    laptop: 'technical specifications battery testing base SSD display weight ports',
    headphones: 'noise cancellation listening time per charge weight sound review',
    television: 'panel diagonal display native refresh rate specifications',
    wearable: 'typical battery life weight size specifications',
    electronics: 'price weight everyday use limitations',
    device: 'technical specifications base configuration battery weight ports',
    housing: 'listing rent floor area lease deposit',
    transport: 'fares upfront recurring cost travel time',
    service: 'pricing terms commitment',
    general: 'official terms cost time requirements'
  };
  const eligible = options.filter((o) => !ambiguous(o.name)),
    plan = [];
  // Each option gets a first-party search before secondary evidence consumes the budget.
  for (const o of eligible) {
    const host = o.url ? new URL(o.url).hostname : brands.find(([rx]) => rx.test(o.name))?.[1];
    plan.push({
      option: o,
      query: o.name + ' ' + topics[profile] + (o.url ? ' ' + new URL(o.url).pathname.slice(0, 100) : ''),
      domains: host ? [host] : []
    });
  }
  for (const o of eligible)
    plan.push({
      option: o,
      query: o.name + ' independent review measured results limitations',
      domains: []
    });
  for (const o of eligible)
    if (plan.length < 8)
      plan.push({
        option: o,
        query: o.name + ' owner or resident experience benefits complaints',
        domains: ['reddit.com']
      });
  if (!['transport', 'general'].includes(profile))
    for (const o of eligible)
      if (plan.length < 8) {
        plan.push({
          option: o,
          query:
            o.name +
            (profile === 'housing'
              ? ' listing current monthly rent lease'
              : ' current price availability configuration'),
          domains: []
        });
      }
  return plan;
}

export const purchaseConditions=['any','new','refurbished','used'];
export const purchaseProfiles=new Set(['phone','tablet','laptop','device','electronics','headphones','television','wearable']);
export const performanceFocuses=['daily','gaming','creative','productivity','battery','audio','display','network','commute'];
export function performanceFocus(context='') {
  if(/\b(?:gaming|games?|fps|frame rate)\b/i.test(context))return 'gaming';
  if(/\b(?:editing|rendering|creator|creative|photoshop|video production)\b/i.test(context))return 'creative';
  if(/\b(?:office|productivity|multitasking|coding|programming|schoolwork)\b/i.test(context))return 'productivity';
  if(/\b(?:commute|travel time|transit)\b/i.test(context))return 'commute';
  if(/\b(?:latency|throughput|internet|network|broadband)\b/i.test(context))return 'network';
  if(/\b(?:noise cancellation|audio|headphones|sound)\b/i.test(context))return 'audio';
  if(/\b(?:(?:everyday|daily|day[ -]to[ -]day|ordinary)(?: use| app)? performance|performance (?:for|in) (?:everyday|daily) use)\b/i.test(context))return 'daily';
  if(/\b(?:display|monitor|brightness|refresh rate)\b/i.test(context))return 'display';
  if(/\b(?:battery|runtime|endurance)\b/i.test(context))return 'battery';
  return 'daily';
}
export function researchInterests(context='',budget='') {
  return {
    price: budget!=='' || /\b(?:price|pricing|cost|value|affordable|budget)\b/i.test(context),
    review: /\b(?:performance|tests?|benchmarks?|reviews?|battery|reliability|gaming|editing|rendering|latency|productivity|multitasking|daily use|everyday)\b/i.test(context),
    performanceFocus:performanceFocus(context),
    battery:/\b(?:battery|endurance|runtime|away from (?:a )?charger)\b/i.test(context),
    compatibility:/\b(?:compatib\w*|software support|specific apps?|ecosystem|operating system|coding|programming)\b/i.test(context),
    owner: /\b(?:everyday|daily|personal use|owners?|reddit|experience|comfort|reliability)\b/i.test(context)
  };
}
export function legacySearchPlan(options,profile,interests={}) {
  const primary=previousPlan(options,profile).slice(0,options.filter(o=>!ambiguous(o.name)).length);
  const topic=({housing:'rent floor area lease',service:'pricing terms',transport:'fares travel time',general:'cost features'})[profile] || 'technical specifications';
  const jobs=primary.map(j=>({...j,stage:'specifications',query:'"'+j.option.name+'" '+topic}));
  const topics={price:'current price matching configuration condition',review:'independent review measured performance testing',owner:'firsthand ownership experience daily use'};
  const targets=Object.keys(topics).filter(k=>interests?.[k]===true);
  if(!targets.length) targets.push('missing evidence');
  for(let round=0;round<targets.length && jobs.length<8;round++) {
    for(const [i,j] of primary.entries()) {
      if(jobs.length===8) break;
      const stage=targets[(round+(primary.length*targets.length+primary.length>8?i:0))%targets.length];
      jobs.push({...j,stage,domains:stage==='owner'?['reddit.com']:[],query:'"'+j.option.name+'" '+(topics[stage]||topic+' review measurements')});
    }
  }
  if (targets[0] !== 'missing evidence') {
    for (const job of primary) {
      if (jobs.length >= 8) break;
      jobs.push({...job,stage:'missing evidence',domains:[],query:'"'+job.option.name+'" '+topic+' review measurements'});
    }
  }
  return jobs;
}

// Search only fixed research topics and public option names. No personal
// notes, budget amounts or inferred user location leave the browser.
const supportDomains={'apple.com':'support.apple.com','lenovo.com':'support.lenovo.com','google.com':'support.google.com','microsoft.com':'support.microsoft.com'};
export const technicalHosts={'lenovo.com':['psref.lenovo.com'],'dell.com':['www.dell.com'],'hp.com':['support.hp.com','www.hp.com'],'asus.com':['www.asus.com'],'acer.com':['www.acer.com']};
export const isTechnicalHost=host=>Object.values(technicalHosts).flat().includes(host);
// Only bounded product attributes may leave the browser; never the dollar budget.
export function purchaseTarget(raw,profile){
  if(profile!=='laptop'||!raw||typeof raw!=='object')return {};
  return Object.fromEntries([['ram',512],['ssd',16000]].filter(([k,max])=>Number.isInteger(raw[k])&&raw[k]>0&&raw[k]<=max).map(([k])=>[k,raw[k]]));
}
export const storageSizes=[64,128,256,512,1000,2000];
export function offerMeetsTarget(offer,interests={}){
  const target=purchaseTarget(interests.purchaseTarget,'laptop');
  return Object.entries(target).every(([k,v])=>Number.isFinite(offer?.hardware?.[k])&&offer.hardware[k]>=v);
}
const retailDomains=['bestbuy.com','amazon.com','newegg.com','bhphotovideo.com','walmart.com','target.com','costco.com'];
const detailTopics={
  phone:'chip processor display weight storage battery video playback main camera',
  tablet:'processor display internal storage weight battery web browsing',
  laptop:'processor memory SSD display weight battery',
  headphones:'listening time noise cancellation weight',
  television:'diagonal display native refresh rate',
  wearable:'typical battery life weight',
  electronics:'model specifications weight',
  device:'battery weight base storage ports',
  housing:'official property listing floor plans floor area lease deposit monthly rent',
  service:'official plan details monthly pricing contract terms setup fees',
  transport:'official fares travel time recurring charges',
  general:'official requirements contract terms cost time'
};
const specPriority={
  playback:'local video playback',streamed:'streamed video playback',web:'wireless web battery',
  ram:'base memory',capacity:'base storage',ssd:'base SSD',grams:'device weight',weight:'device weight',
  camera:'main camera',display:'display diagonal',area:'living area',rent:'monthly rent',
  monthly:'monthly fee',term:'minimum contract term',lease:'lease term',deposit:'security deposit',
  commute:'one-way commute',time:'time required',trip:'one-way fare',upfront:'upfront fees',
  listening:'listening time',runtime:'battery life',refresh:'native refresh rate'
};
export function discoverySearchPlan(options,profile,interests={}) {
  const jobs=legacySearchPlan(options,profile,interests);
  const electronics=['phone','tablet','laptop','device','electronics','headphones','television','wearable'].includes(profile);
  const keys=criteriaFor(profile,options.map(o=>o.name));
  const priority=keys.filter(k=>interests.priorityKeys?.includes(k)&&specPriority[k]).slice(0,3).map(k=>specPriority[k]).join(' ');
  const topic=detailTopics[profile]||detailTopics.general;
  return jobs.map(job=>{
    const exact='"'+job.option.name.replaceAll('"','')+'"';
    const hint=job.option.url?' '+new URL(job.option.url).pathname.slice(0,100):'';
    let query, domains=job.domains;
    switch(job.stage){
      case 'specifications':
        if(electronics&&!job.option.url&&supportDomains[domains[0]])domains=[supportDomains[domains[0]]];
        query=exact+' '+(electronics?'official support tech specs technical specifications ':'')+topic+hint;
        break;
      case 'missing evidence':
        query=exact+' '+(electronics?'support manual technical specifications ':'official details ')+(priority||topic);
        break;
      case 'price':
        if(electronics)domains=[...retailDomains,...(job.option.url?[new URL(job.option.url).hostname]:[])];
        query=exact+' '+(profile==='housing'?'current available unit monthly rent lease location floor plan USD':
          profile==='service'?'current plan pricing USD per month region contract fees':
          electronics?'current retailer in stock purchase price USD US '+(['phone','tablet','laptop','device'].includes(profile)?'storage configuration ':'')+(profile==='phone'?'unlocked ':'')+'condition '+(/\b(?:used|refurbished|renewed|pre.owned)\b/i.test(job.option.name)?'used refurbished':'new'):
          'current available price USD location terms');
        break;
      case 'review':
        query=exact+' '+(['phone','tablet','laptop','device','electronics'].includes(profile)?
          'independent processor CPU benchmark Geekbench version single core multi core real world performance':
          profile==='housing'?'independent resident review maintenance noise amenities':
          profile==='service'?'independent measured service performance reliability limitations':
          'independent review measured performance testing')+(priority?' '+priority:'');
        break;
      case 'owner':
        query=exact+' '+(profile==='housing'?'firsthand resident experience lease maintenance daily living':
          profile==='service'?'firsthand customer experience reliability value':'firsthand ownership experience daily use');
        break;
    }
    return {...job,query,domains,priorityKeys:keys.filter(k=>interests.priorityKeys?.includes(k)),performance:job.stage==='review'&&['phone','tablet','laptop','device','electronics'].includes(profile)};
  });
}
// Purchase searches target storefronts, not the merchant's entire corporate
// domain (e.g. cloud docs, podcasts or store-location pages). Condition is an
// explicit bounded preference; "any" never adds "new".
const primaryRetail=['www.bestbuy.com','www.walmart.com','www.amazon.com','www.newegg.com','www.bhphotovideo.com'];
const resaleRetail=['www.backmarket.com','swappa.com','www.ebay.com'];
export const independentDomains=['www.notebookcheck.net','www.pcmag.com','www.tomsguide.com','www.rtings.com'];
export function focusFor(profile,focus='daily'){
  if(profile==='headphones')return ['battery','audio'].includes(focus)?focus:'audio';
  if(profile==='television')return 'display';
  if(profile==='wearable')return 'battery';
  if(profile==='transport')return 'commute';
  if(profile==='service')return focus==='network'?'network':'daily';
  return performanceFocuses.includes(focus)?focus:'daily';
}
function priorSearchPlan(options,profile,interests={}) {
  const jobs=discoverySearchPlan(options,profile,interests);
  const retail=purchaseProfiles.has(profile),condition=purchaseConditions.includes(interests.purchaseCondition)?interests.purchaseCondition:'any';
  const focus=focusFor(profile,interests.performanceFocus);
  const mixed=mixedDecision({options,profile});
  const focusTopics={daily:'Geekbench 6 CPU single core multi core benchmark review',gaming:(profile==='laptop'?'3DMark Time Spy':'3DMark Wild Life Extreme')+' gaming GPU FPS benchmark review',creative:profile==='laptop'?'Cinebench 2024 rendering benchmark review':'same app video export rendering timed benchmark review',productivity:'PCMark productivity benchmark review',battery:'measured battery rundown test review',audio:'measured noise cancellation listening test review',display:'measured brightness response time test review',network:'measured download upload speed latency same test',commute:'measured travel time route test'};
  return jobs.map(job=>{
    const exact='"'+job.option.name.replaceAll('"','')+'"';
    const hint=job.option.url?[new URL(job.option.url).hostname]:[];
    let result={...job,purchaseCondition:condition,performanceFocus:focus};
    // Unlike options need a common outcome, not identical technical
    // specifications. Use only fixed cost/use topics and public names.
    // Cached older query variants remain supported by cacheCandidates.
    if(mixed.combinedCosts&&['specifications','price','missing evidence'].includes(job.stage)){
      const kind=typeFor(job.option.name);
      const owns=profile==='transport'&&/\b(?:car|vehicle|drive|driving|owning|buying)\b/i.test(job.option.name)&&
        !/\b(?:uber|lyft|rideshare|ride.?hail|taxi)\b/i.test(job.option.name);
      const topic=profile==='transport'?(owns?'purchase upfront ownership recurring operating costs travel time':'one way fare per trip recurring fees travel time availability'):
        kind==='service'?'official subscription monthly pricing setup fees contract terms time required':
        kind==='housing'?'official housing recurring rent upfront fees travel time terms':
        'purchase upfront cost recurring fees time required conditions';
      const followup=job.stage==='price'?' current pricing and payment terms':
        job.stage==='missing evidence'?' detailed cost breakdown and usage assumptions':' official details';
      result={...result,query:exact+' '+topic+followup};
    }else if(job.stage==='price'&&retail){
      const conditionWord=condition==='any'?'':condition==='used'?' pre-owned used':condition==='refurbished'?' refurbished renewed':' new';
      result={...result,domains:[...new Set([...(condition==='used'||condition==='refurbished'?resaleRetail:primaryRetail),...hint])],
        query:exact+(profile==='phone'?' unlocked':'')+conditionWord+' buy price in stock US'};
    }else if(job.stage==='review'&&retail){
      // Both options get the same test target and publisher set. Geekbench
      // result pages may support context, but only matched aggregate or
      // consistent measured review observations qualify for a comparison.
      result={...result,domains:focus==='daily'?['browser.geekbench.com',...independentDomains]:independentDomains,
        query:exact+' '+focusTopics[focus],performance:true};
    }else if(job.stage==='review'&&!retail&&['network','commute'].includes(focus)){
      result={...result,query:exact+' '+focusTopics[focus],performance:true};
    }else if(job.stage==='missing evidence'&&retail&&interests.price&&interests.review){
      // These are different pre-planned discovery queries, not retries.
      result={...result,stage:'price followup',domains:[...new Set([...(condition==='new'?['www.bestbuy.com','www.bhphotovideo.com','www.walmart.com']:resaleRetail),...hint])],
        query:exact+(profile==='phone'?' unlocked':'')+(condition==='any'?'':condition==='used'?' pre-owned':condition==='refurbished'?' refurbished':' new')+' for sale US price available'};
    }
    return result;
  });
}
function priorLaptopPlan(options,profile,interests={}){
  const jobs=priorSearchPlan(options,profile,interests);
  if(profile!=='laptop')return jobs;
  const focus=focusFor(profile,interests.performanceFocus);
  return jobs.map(job=>{
    const exact='"'+job.option.name.replaceAll('"','')+'"';
    if(job.stage==='specifications'){
      const domains=job.domains.includes('support.lenovo.com')?['psref.lenovo.com','support.lenovo.com']:job.domains;
      return {...job,domains,query:job.query+(interests.compatibility?' operating system supported software':'')};
    }
    // The CPU benchmark is a cross-platform proxy, not a claim that an
    // individual app runs equally well on macOS and Windows.
    if(job.stage==='review'&&focus==='productivity')return {...job,
      query:exact+' Geekbench 6 CPU single core multi core cross platform productivity benchmark review',
      domains:['browser.geekbench.com',...independentDomains],performance:true};
    if(job.stage==='review'&&focus==='gaming')return {...job,
      query:exact+' same cross platform game version graphics settings measured FPS review',performance:true};
    if(interests.battery&&focus!=='battery'&&['price followup','missing evidence'].includes(job.stage))return {...job,stage:'battery review',
      query:exact+' measured Wi-Fi web browsing battery rundown test same brightness review',
      domains:independentDomains,performance:true,performanceFocus:'battery'};
    return job;
  });
}
function previousTargetPlan(options,profile,interests={}){
  const jobs=priorLaptopPlan(options,profile,interests);
  const target=purchaseTarget(interests.purchaseTarget,profile);
  return jobs.map(job=>{
    const name=job.option.name.replace(/\s+(?:laptop|notebook)$/i,'').replaceAll('"','');
    const root=brands.find(([rx])=>rx.test(job.option.name))?.[1];
    const exact='"'+name+'"';
    if(job.stage==='specifications'&&!job.option.url&&root&&purchaseProfiles.has(profile)&&!(root==='apple.com'&&profile!=='laptop')){
      const domains=[...new Set([...(technicalHosts[root]||[]),...(supportDomains[root]?[supportDomains[root]]:[]),root])];
      return {...job,domains,query:exact+' product technical specifications '+(profile==='laptop'?'product specification reference processor memory SSD display weight battery operating system'+(interests.compatibility?' supported software':''):detailTopics[profile]||'model specifications')};
    }
    if(['price','price followup'].includes(job.stage)&&profile==='laptop'){
      const condition=job.purchaseCondition==='any'?'':job.purchaseCondition+' ';
      const config=[target.ram?target.ram+' GB RAM':'',target.ssd?target.ssd+' GB SSD':''].filter(Boolean).join(' ');
      return {...job,purchaseTarget:target,domains:[...new Set([...job.domains,...(root?[root]:[])])],
        query:exact+' '+(config?config+' ':'')+condition+(job.stage==='price'?'buy in stock US purchase price':'available exact configuration US retail price')};
    }
    if(job.stage==='review'&&profile==='laptop')return {...job,query:job.query.replace('"'+job.option.name.replaceAll('"','')+'"',exact)};
    return job;
  });
}
export function searchPlan(options,profile,interests={}){
  return previousTargetPlan(options,profile,interests).map(job=>{
    const name='"'+job.option.name.replaceAll('"','')+'"';
    if(job.stage==='owner')return {...job,query:name+' daily use pros cons problems'};
    if(job.stage==='review')return {...job,domains:job.domains.filter(d=>d!=='browser.geekbench.com'),query:job.query+' hands-on strengths weaknesses'};
    if(purchaseProfiles.has(profile)){
      // Keep geography out of the text. Long location suffixes displaced
      // the requested model even on manufacturer support sites.
      if(job.stage==='specifications')return {...job,country:'united states',
        exactModel:!job.option.url&&profile!=='laptop'&&job.option.name.length<=40&&/\d/.test(job.option.name)};
      if(job.stage.startsWith('price'))return {...job,query:job.query+' "add to cart" SKU'};
    }
    return job;
  });
}
// A different, shorter search on the wider manufacturer domain can
// replace an optional discussion slot when the primary search missed.
export function specAlternative(job,profile){
  if(job.stage!=='owner'||!purchaseProfiles.has(profile)||job.option.url)return;
  const root=brands.find(([rx])=>rx.test(job.option.name))?.[1];
  if(!root)return;
  return {stage:'specification discovery',option:job.option,domains:[root],
    query:'"'+job.option.name.replaceAll('"','')+'" technical specifications',country:'united states'};
}
export function cacheCandidates(options,profile,plan=[]) {
  const oldFlags={...plan[0],price:plan.some(j=>j.stage==='price'),review:plan.some(j=>j.stage==='review'),owner:plan.some(j=>j.stage==='owner')};
  const all = [...previousTargetPlan(options,profile,oldFlags),...previousPlan(options,profile),...legacySearchPlan(options,profile),...discoverySearchPlan(options,profile),...searchPlan(options,profile),...priorSearchPlan(options,profile),...priorLaptopPlan(options,profile),...plan];
  for (const stage of ['price','review','owner']) all.push(...legacySearchPlan(options,profile,{[stage]:true}),...discoverySearchPlan(options,profile,{[stage]:true}),...searchPlan(options,profile,{[stage]:true}),...priorSearchPlan(options,profile,{[stage]:true}),...priorLaptopPlan(options,profile,{[stage]:true}));
  const previousPriorities=plan[0]?.priorityKeys||[];
  // Only look up these old community queries in the private raw cache.
  // Uncached aliases never become approved search jobs.
  for(const {previousQuery,option,stage} of plan)
    if(previousQuery)all.push({option,stage,query:previousQuery,domains:['reddit.com']});
  all.push(...discoverySearchPlan(options,profile,{price:true,review:true,priorityKeys:previousPriorities}),
    ...discoverySearchPlan(options,profile,{price:true,review:true,owner:true,priorityKeys:previousPriorities}));
  if(purchaseProfiles.has(profile)){
    for(const condition of purchaseConditions)all.push(...searchPlan(options,profile,{price:true,review:true,purchaseCondition:condition}),...priorSearchPlan(options,profile,{price:true,review:true,purchaseCondition:condition,performanceFocus:'productivity'}));
    for(const performanceFocus of performanceFocuses)all.push(...searchPlan(options,profile,{review:true,performanceFocus}),...priorSearchPlan(options,profile,{review:true,performanceFocus}));
  }
  if(profile==='laptop'){
    const flags={price:plan.some(j=>j.stage==='price'),review:plan.some(j=>j.stage==='review' || j.stage==='battery review'),owner:plan.some(j=>j.stage==='owner'),priorityKeys:previousPriorities,
      purchaseCondition:plan[0]?.purchaseCondition,performanceFocus:plan.find(j=>j.stage==='review')?.performanceFocus};
    all.push(...priorSearchPlan(options,profile,flags),...priorLaptopPlan(options,profile,{...flags,battery:true,compatibility:true}),...searchPlan(options,profile,{...flags,battery:true,compatibility:true}));
  }
  return [...new Map(all.map(job=>[JSON.stringify([job.query,job.domains]),job])).values()];
}
