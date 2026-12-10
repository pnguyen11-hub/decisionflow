import {observations,observationKind} from '../public/lib/observations.js';
import {evaluate} from '../public/lib/evidence.js';
import {specRows} from '../public/lib/spec-tables.js';
export { matchesOption } from '../public/lib/identity.js';
import { otherModel, matchesOption, mentionsOption, confirmedDate } from '../public/lib/identity.js';
import { scopeSource } from './passages.js';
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
export function collect(results, option, now, sources, options=[option], {extracted=false}={}) {
  for (const item of results.slice(0, 4)) {
    const url = publicURL(item.url);
    if (!url || typeof item.title !== 'string') continue;
    const title = item.title.slice(0,240);
    const path = new URL(url).pathname;
    if ((!matchesOption(title,option.name) && !mentionsOption(title,option.name)) ||
        (otherModel(path,option.name) && !mentionsOption(path,option.name))) continue;
    const category = roleOf(url,option);
    const sections = scopeSource(item,option,options);
    if (!sections.length) continue;
    const excerpt = [...new Set(sections.map(s=>[s.heading,s.anchor,s.text].filter(Boolean).join('\n')))].join('\n\n');
    // Only the checked scope is used for facts; the original response remains in the raw cache.
    const rows = ['Other source','Independent review','Official','Provided website'].includes(category)
      ? sections.filter(s=>!s.column&&/\b(?:specifications|specs)\b/i.test(title+' '+s.heading)).flatMap(s=>specRows(['# '+title,s.heading,s.text].join('\n'),option.name)) : [];
    const existing = sources.find(s => s.optionId === option.id && s.url === url);
    const published=confirmedDate(item.published_date,title,category,excerpt,now);
    if (existing) {
      if(extracted && Array.isArray(existing.scopeSections)){
        const merged=[...new Map([...existing.scopeSections,...sections].map(s=>[JSON.stringify(s),s])).values()];
        existing.scopeSections=merged;
        existing.excerpt=[...new Set(merged.map(s=>[s.heading,s.anchor,s.text].filter(Boolean).join('\n')))].join('\n\n');
        existing.specRows=[...new Set([...(existing.specRows||[]),...rows])];
        // Do not make older price evidence look fresh because a new capture
        // lacks a publication date or has a different date.
        if(existing.published!==published)existing.published=null;
        existing.extractedAt=now;
      }
      continue;
    }
    // A different regional duplicate need not appear more than once.
    if(sources.some(s=>s.optionId===option.id&&s.excerpt===excerpt))continue;
    sources.push({
      id: 's' + (sources.length + 1),
      optionId: option.id,
      title,
      url,
      excerpt,
      specRows:[...new Set(rows)], scopeSections:sections, category, model:option.name,
      retrieved: now,
      published, ...(extracted?{extractedAt:now}:{})
    });
  }
}

export function alreadyCovered(job,sources,profile) {
  if (job.stage==='cached evidence' || job.stage==='offline replay') return false;
  if (profile && job.stage) {
    const rows=evaluate([job.option],profile,sources,new Date().toISOString());
    // Only a cached matching price search establishes that current offers were checked.
    if (job.stage === 'price') return false;
    if(job.stage==='review' || job.stage==='owner') {
      const kind=job.stage==='review'?'Independent test':'Owner experience';
      return sources.some(s=>s.optionId===job.option.id && observations(s).some(q=>observationKind(s,q)===kind));
    }
    const specs=Object.entries(rows).filter(([key])=>!['price','monthly','rent'].includes(key));
    const known=specs.filter(([,row])=>row[job.option.id]?.value!=null).length;
    return specs.length>0 && known>=Math.min(specs.length,Math.max(3,Math.ceil(specs.length*0.75)));

  }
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
