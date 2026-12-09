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

export function searchPlan(options,profile) {
  const primary=previousPlan(options,profile).slice(0,options.filter(o=>!ambiguous(o.name)).length);
  const topic=({housing:'rent floor area lease',service:'pricing terms',transport:'fares travel time',general:'cost features'})[profile] || 'technical specifications';
  return [
    ...primary.map(j=>({...j,stage:'specifications',query:'"'+j.option.name+'" '+topic})),
    ...primary.map(j=>({...j,stage:'missing evidence',domains:[],query:'"'+j.option.name+'" '+topic+' review measurements'}))
  ];
}
