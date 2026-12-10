import { ambiguous } from './domain.js';
export const brands = [
  [/macbook|iphone|ipad|airpods|apple watch/i, 'apple.com'],
  [/thinkpad|lenovo/i, 'lenovo.com'],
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

export function researchInterests(context='',budget='') {
  return {
    price: budget!=='' || /\b(?:price|pricing|cost|value|affordable|budget)\b/i.test(context),
    review: /\b(?:performance|tests?|benchmarks?|reviews?|battery|reliability)\b/i.test(context),
    owner: /\b(?:everyday|daily|personal use|owners?|reddit|experience|comfort|reliability)\b/i.test(context)
  };
}
export function searchPlan(options,profile,interests={}) {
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

export function cacheCandidates(options,profile) {
  const all = [...previousPlan(options,profile), ...searchPlan(options,profile)];
  for (const stage of ['price','review','owner']) all.push(...searchPlan(options,profile,{[stage]:true}));
  return [...new Map(all.map(job=>[job.query,job])).values()];
}
