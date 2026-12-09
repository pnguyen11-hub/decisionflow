export { matchesOption } from '../public/lib/identity.js';
import { otherModel, matchesOption, confirmedDate } from '../public/lib/identity.js';
import { passages } from './passages.js';
import {
  publicURL
} from '../public/lib/domain.js';
const domainIs = (host, list) => list.some(d => host === d || host.endsWith('.' + d));
import { brands } from '../public/lib/research-plan.js';
export { searchPlan } from '../public/lib/research-plan.js';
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
export function collect(results, option, now, sources) {
  for (const item of results.slice(0, 4)) {
    const url = publicURL(item.url);
    if (!url || typeof item.title !== 'string') continue;
    const title = item.title.slice(0,240);
    if (!matchesOption(title,option.name) || otherModel(new URL(url).pathname,option.name)) continue;
    const excerpt = passages(item,option.name);
    if (!excerpt) continue;
    const existing = sources.find(s => s.optionId === option.id && (s.url === url || s.excerpt === excerpt));
    if (existing) {
      if (!existing.excerpt.includes(excerpt)) existing.excerpt = (existing.excerpt+'\n'+excerpt).slice(0,15000);
      continue;
    }
    const category = roleOf(url,option);
    sources.push({
      id: 's' + (sources.length + 1),
      optionId: option.id,
      title,
      url,
      excerpt,
      category, model:option.name,
      retrieved: now,
      published: confirmedDate(item.published_date,title,category,excerpt,now)
    });
  }
}

export function alreadyCovered(job,sources) {
  const category = job.query.endsWith('independent review measured results limitations') ? 'Independent review' :
    job.domains[0] === 'reddit.com' ? 'Community' : null;
  return category && sources.some(s=>s.optionId===job.option.id && s.category===category);
}

export function checkSourceDates(sources) {
  const introductions = new Map();
  for (const src of sources) {
    if(src.category!=='Official') continue;
    const match=src.excerpt.match(/(?:year introduced|release year|year released)\s*[:|\s]+(20\d{2})\b/i);
    if(match) introductions.set(src.optionId,Number(match[1]));
  }
  for (const src of sources) {
    if (src.published && Number(src.published.slice(0,4))<introductions.get(src.optionId)) src.published=null;
  }
}
