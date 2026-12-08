import {
  publicURL,
  ambiguous, iPhoneModelsIn
} from '../public/lib/domain.js';
const normalize = s => s.toLowerCase().normalize('NFKC').replace(/[‐‑–—]/g, '-').replace(/[^a-z0-9]+/g, ' ').trim();
const domainIs = (host, list) => list.some(d => host === d || host.endsWith('.' + d));
const brands = [
  [/macbook|iphone|ipad|airpods|apple watch/i, 'apple.com'],
  [/thinkpad|lenovo/i, 'lenovo.com'],
  [/pixel|google one/i, 'google.com'],
  [/samsung|galaxy/i, 'samsung.com'],
  [/surface|microsoft 365/i, 'microsoft.com'],
  [/gonzaga/i, 'gonzaga.edu'],
  [/\buber\b/i, 'uber.com'],
  [/\blyft\b/i, 'lyft.com']
];
export function roleOf(url, option) {
  const host = new URL(url).hostname;
  if (domainIs(host, ['reddit.com', 'forums.macrumors.com', 'discussions.apple.com', 'answers.microsoft.com',
      'community.lenovo.com', 'us.community.samsung.com'
    ])) return 'Community';
  if (domainIs(host, ['bestbuy.com', 'amazon.com', 'newegg.com', 'apartments.com', 'zillow.com'])) return 'Marketplace';
  if (domainIs(host, ['rtings.com', 'notebookcheck.net', 'tomsguide.com', 'theverge.com', 'arstechnica.com',
      'consumerreports.org', 'pcmag.com'
    ])) return 'Independent review';
  if (brands.some(([rx, d]) => rx.test(option.name) && domainIs(host, [d]))) return 'Official';
  if (option.url && new URL(option.url).hostname === host) return 'Provided website';
  return 'Other source';
}
export function matchesOption(title, name) {
  if (ambiguous(name)) return false;
  const text = ' ' + normalize(title) + ' ';
  if (/iphone/i.test(name)) {
    const asked=iPhoneModelsIn(name), found=iPhoneModelsIn(title);
    if (asked.length && (!found.length || found.some(model=>model!==asked[0]))) return false;
  }
  const terms = normalize(name).split(' ').filter(t => !['the', 'a', 'an', 'inch', 'in'].includes(t));
  if (/\b(vs|versus|compared|comparison)\b/i.test(title)) return false;
  if (/\bmacbook\b/i.test(name)) {
    if (/\bair\b/i.test(title) && /\bpro\b/i.test(title) && !/M\d\s+Pro/i.test(name)) return false;
    if (/\bM\d\s+(?:Pro|Max|Ultra)\b/i.test(title) && !/\bM\d\s+(?:Pro|Max|Ultra)\b/i.test(name)) return false;
    if (/\bM[1-9]\b/ig.test(name) && [...title.matchAll(/\bM([1-9])\b/ig)].some(m => !new RegExp('\\bM' + m[1] + '\\b', 'i')
        .test(name))) return false;
    const sizes = title.match(/\b(?:13|14|15|16)(?=.?(?:inch|["″]))/gi) || [];
    if (sizes.some(s => !new RegExp('\\b' + s + '\\b').test(name))) return false;
  }
  const editions = /\b(ultra|plus|mini|max|pro|premium|lite|fe)\b/ig;
  if (!/\bmacbook\b/i.test(name) && /iphone|pixel|galaxy|ipad|surface/i.test(name) && [...title.matchAll(editions)].some(
      m => !new RegExp('\\b' + m[1] + '\\b', 'i').test(name))) return false;
  return terms.every(t => text.includes(' ' + t + ' '));
}
export function collect(results, option, now, sources) {
  for (const item of results.slice(0, 4)) {
    const url = publicURL(item.url);
    if (!url || typeof item.title !== 'string' || typeof item.content !== 'string') continue;
    const title = item.title.slice(0, 240),
      excerpt = item.content.replace(/[^\S\n]+/g, ' ').trim().slice(0, 1600);
    if (!excerpt || !matchesOption(title, option.name)) continue;
    if (sources.some(s => s.optionId === option.id && (s.url === url || s.excerpt === excerpt))) continue;
    const date = typeof item.published_date === 'string' ? Date.parse(item.published_date) : NaN;
    sources.push({
      id: 's' + (sources.length + 1),
      optionId: option.id,
      title,
      url,
      excerpt,
      category: roleOf(url, option),
      retrieved: now,
      published: Number.isFinite(date) && date <= Date.parse(now) ? new Date(date).toISOString().slice(0, 10) : null
    });
  }
}
export function searchPlan(options, profile) {
  const topics = {
    phone: 'official technical specifications diagonal display weight base storage main camera video playback',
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
  const eligible = options.filter(o => !ambiguous(o.name)),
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
  for (const o of eligible) plan.push({
    option: o,
    query: o.name + ' independent review measured results limitations',
    domains: []
  });
  for (const o of eligible)
    if (plan.length < 8) plan.push({
      option: o,
      query: o.name + ' owner or resident experience benefits complaints',
      domains: ['reddit.com']
    });
  if (!['transport','general'].includes(profile))
    for (const o of eligible)
      if (plan.length < 8) {
        plan.push({
          option: o,
          query: o.name + (profile === 'housing' ? ' listing current monthly rent lease' :
            ' current price availability configuration'),
          domains: []
        });
      }
  return plan;
}
