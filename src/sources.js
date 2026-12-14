import {localIdentity,locationTarget,addressKey,transportIdentity} from './local-identity.js';
import {benchmarkIdentitySection,officialBenchmarkIdentity} from './benchmark-identity.js';
import {documentResource,documentDetails,officialDocumentDetails} from '../public/lib/document-records.js';
import {checkedBenchmarkGroups} from './benchmarks.js';
import {relevantBenchmarkGroups} from '../public/lib/performance.js';
import {observations,observationKind} from '../public/lib/observations.js';
import {evaluate,sourceQuotes,supportedValue} from '../public/lib/evidence.js';
import {electronicOfferSource,retailOffer} from '../public/lib/offers.js';
import {specRows} from '../public/lib/spec-tables.js';
import {reviewPassages} from '../public/lib/review-context.js';
export { matchesOption } from '../public/lib/identity.js';
import { otherModel, matchesOption, mentionsOption, confirmedDate, officialIdentityNames, multipleStartingPrices } from '../public/lib/identity.js';
import { scopeSource,contentIdentity,retailListingSection,benchmarkListingSection,compatibilityListSection,namedRows } from './passages.js';
import {
  publicURL,criteriaFor
} from '../public/lib/domain.js';
const domainIs = (host, list) => list.some(d => host === d || host.endsWith('.' + d));
import { brands, isTechnicalHost } from '../public/lib/research-plan.js';
export { searchPlan } from '../public/lib/research-plan.js';
export function roleOf(url, option) {
  const host = new URL(url).hostname;
  if (domainIs(host, ['reddit.com', 'forums.macrumors.com', 'discussions.apple.com', 'answers.microsoft.com',
      'community.lenovo.com', 'us.community.samsung.com'
    ])) return 'Community';
  if (domainIs(host, ['bestbuy.com', 'amazon.com', 'newegg.com', 'bhphotovideo.com', 'walmart.com', 'target.com', 'costco.com', 'backmarket.com', 'swappa.com', 'ebay.com', 'apartments.com', 'zillow.com'])) return 'Marketplace';
  if(host==='browser.geekbench.com')return 'Benchmark database';
  if (domainIs(host, ['rtings.com', 'notebookcheck.net', 'tomsguide.com', 'theverge.com', 'arstechnica.com',
      'consumerreports.org', 'pcmag.com'
    ])) return 'Independent review';
  if (brands.some(([rx, d]) => rx.test(option.name) && domainIs(host, [d]))) return 'Official';
  if (option.url && new URL(option.url).hostname === host) return 'Provided website';
  return 'Other source';
}
import {marketPage} from '../public/lib/market.js';
export function sourceRank(item,option) {
  const url=publicURL(item.url);
  if(!url)return -1;
  const u=new URL(url),category=roleOf(url,option),title=item.title||'';
  const support=/^(?:support|help|docs|documentation|kb|manuals)\./i.test(u.hostname)||/\/(?:support|help|docs|manuals|technical-specifications|tech-specs)\b/i.test(u.pathname);
  const technical=/\b(?:tech(?:nical)? specs|specifications?|product specification reference|manual|datasheet|floor plans?|plan details|contract terms)\b/i.test(title)|| (category==='Official'&&isTechnicalHost(u.hostname)&&/\b(?:product specifications?|technical specifications?|platform specifications?|specification reference)\b/i.test(String(item.raw_content||item.content||'').slice(0,12000)));
  const identityNames=category==='Official'?officialIdentityNames({...item,url},option):[option.name];
  const exact=identityNames.some(n=>matchesOption(title,n));
  return Number(Boolean(localIdentity({...item,url},option)?.official))*100+Number(exact)*8+Number(category==='Official'||category==='Provided website')*6+
    Number(support)*8+Number(technical)*5+Number(category==='Official'&&isTechnicalHost(u.hostname)&&technical)*10-Number(!contentIdentity(item,option,{identityNames}).ok)*40;
}
// A result belongs to a query, not necessarily to one option. Recheck
// identity, country, role and passages separately for every named subject.
// Never clone an already-scoped source or give its claims a second owner.
export function collectResults(results,primary,now,sources,options,settings={}) {
  collect(results,primary,now,sources,options,settings);
  for(const other of options){
    if(other.id===primary.id)continue;
    const shared=results.filter(item=>typeof item?.title==='string'&&
      (mentionsOption(item.title,other.name)||
        /^\s*\|/m.test(item.raw_content||item.content||'')&&namedRows(item,other).length));
    if(shared.length)collect(shared,other,now,sources,options,settings);
  }
  // Supplement only a review that passed the normal identity and source
  // checks on both sides of this same capture. Never admit a page this way.
  if(options.length===2)for(const item of results.slice(0,4)){
    const url=publicURL(item.url);
    if(!url||!item.raw_content||!options.every(o=>mentionsOption(item.title,o.name)))continue;
    const pair=options.map(o=>sources.find(s=>s.optionId===o.id&&s.category==='Independent review'&&
      s.url===url&&s.model===o.name&&s.title===item.title&&s.retrieved===now));
    if(!pair.every(Boolean))continue;
    const passages=reviewPassages(item.raw_content,options);
    if(passages.length)for(const source of pair)source.reviewPassages=passages;
  }
}
export function collect(results, option, now, sources, options=[option], {extracted=false,recheck=false,diagnostics=[],profile}={}) {
  let accepted=0;
  const rank=item=>sourceRank(item,option)+(publicURL(item.url)?marketPage(item.url,profile,roleOf(item.url,option)).rank||0:0);
  for (const item of results.slice(0, 4).sort((a,b)=>rank(b)-rank(a))) {
    const url = publicURL(item.url);
    if (!url || typeof item.title !== 'string') continue;
    const title = item.title.slice(0,240);
    const path = new URL(url).pathname;
    const prior=sources.find(s=>s.optionId===option.id&&s.localIdentity?.official&&!s.localIdentity.contextOnly);
    const local=localIdentity({...item,url},option,prior);
    const transport=transportIdentity({...item,url},option);
    const terms=option.name.toLowerCase().match(/[a-z0-9]+/g)||[];
    const titleTerms=new Set(title.toLowerCase().match(/[a-z0-9]+/g)||[]);
    const meaningful=terms.filter(t=>t.length>=3&&!/^(?:the|and|for|with|apartments?|housing|services?|ride|rides|buy|used|use|car)$/.test(t));
    const lead=meaningful.length>0&&meaningful.filter(t=>titleTerms.has(t)).length>=Math.min(2,meaningful.length);
    const reject=(reason,uncertain=false)=>diagnostics.push({optionId:option.id,url,status:'rejected',reason,...(uncertain&&lead?{candidateTitle:title}: {})});
    if(local&&prior&&addressKey(local.address)!==addressKey(prior.localIdentity.address)){
      diagnostics.push({optionId:option.id,url,status:'rejected',reason:'Street address conflicts with the identified property website'});continue;
    }
    if(locationTarget(option)&&!local){
      reject('Requested location and entity address could not be established',true);continue;
    }
    const category=local?.official?'Official':roleOf(url,option);
    const market=marketPage(url,profile,category);
    if(market.reason){reject(market.reason);continue;}
    if(market.key&&sources.some(s=>s.optionId===option.id&&s.url!==url&&marketPage(s.url,profile,s.category).key===market.key)){
      reject('Duplicate regional document');continue;
    }
    const identityNames=category==='Official'?officialIdentityNames({...item,url},option):[option.name];
    if(local||transport)identityNames.push((local||transport).alias);
    const settings={extracted,identityNames,review:category==='Independent review',
      allowNamedRows:['Official','Provided website','Marketplace'].includes(category),
      allowDocumentRecords:['Official','Provided website'].includes(category)&&
        (!!documentResource(url)||/\b(?:specifications?|datasheet|technical reference)\b/i.test(title))};
    const rowMatch=settings.allowNamedRows&&namedRows(item,option,settings).length>0;
    const exactBenchmark=category==='Benchmark database'?benchmarkIdentitySection({...item,url},option,sources):null;
    const list=category==='Official'?compatibilityListSection(item,option,identityNames):null;
    if(!list&&!rowMatch&&!exactBenchmark&&((!identityNames.some(n=>matchesOption(title,n)||mentionsOption(title,n)))||
      (otherModel(path,option.name)&&!mentionsOption(path,option.name)))){
      reject('Search title or URL does not establish the exact requested identity',true);continue;
    }
    const identity=list||exactBenchmark?{ok:true}:contentIdentity(item,option,settings);
    let sections=exactBenchmark?[exactBenchmark]:list?[list]:identity.ok?scopeSource(item,option,options,settings):[];
    if(identity.ok&&['Marketplace','Official','Provided website'].includes(category)&&electronicOfferSource({category,url,model:option.name,purchaseProfile:profile})){
      const offer=retailListingSection({...item,url},option,options);
      if(offer)sections=[offer,...sections.filter(s=>s.text!==offer.text)];
    }
    if(identity.ok&&!exactBenchmark&&category==='Benchmark database'){
      if(officialBenchmarkIdentity(sources,option).processors.length){
        diagnostics.push({optionId:option.id,url,status:'rejected',reason:'Benchmark did not establish the exact processor and device identity'});continue;
      }
      const benchmark=benchmarkListingSection({...item,url},option);
      if(benchmark)sections=[benchmark,...sections.filter(s=>s.text!==benchmark.text)];
    }
    if (!sections.length) {
      reject(identity.reason||'No option-specific evidence in page content',true);
      continue;
    }
    accepted++;
    const excerpt = [...new Set(sections.map(s=>[s.heading,s.anchor,s.text].filter(Boolean).join('\n')))].join('\n\n');
    // Only the checked scope is used for facts; the original response remains in the raw cache.
    const rows = ['Other source','Independent review','Official','Provided website'].includes(category)
      ? sections.filter(s=>!s.column&&/\b(?:specifications|specs)\b/i.test(title+' '+s.heading)).flatMap(s=>specRows(['# '+title,s.heading,s.text].join('\n'),option.name)) : [];
    const existing = sources.find(s => s.optionId === option.id && s.url === url);
    const published=confirmedDate(item.published_date,title,category,excerpt,now);
    const catalog=multipleStartingPrices(item.raw_content||item.content);
    const offerSource={url,category,model:option.name,purchaseProfile:profile,excerpt,scopeSections:sections,...(catalog?{mixedCatalog:true}:{})};
    const observed=extracted&&!item.published_date?sourceQuotes(offerSource).filter(q=>retailOffer(q,offerSource)):[];
    const offerObservation=observed.length?{retrieved:now,quotes:observed}:null;
    if (existing) {
      if(catalog)existing.mixedCatalog=true;
      if(recheck&&Array.isArray(existing.scopeSections)){
        const newSections=sections;
        if(newSections.length){
          existing.scopeSections=existing.extractedAt?[...new Map([...newSections,...existing.scopeSections].map(s=>[JSON.stringify(s),s])).values()]:newSections;
          existing.excerpt=[...new Set(existing.scopeSections.map(s=>[s.heading,s.anchor,s.text].filter(Boolean).join('\n')))].join('\n\n');
          existing.category=category;existing.specRows=[...new Set([...rows,...(existing.extractedAt?existing.specRows||[]:[])])];
          if(category==='Official')existing.identityNames=identityNames;
          if(profile)existing.purchaseProfile=profile;
        }
      }
      if(extracted && Array.isArray(existing.scopeSections)){
        const merged=[...new Map([...existing.scopeSections,...sections].map(s=>[JSON.stringify(s),s])).values()];
        existing.scopeSections=merged;
        existing.excerpt=[...new Set(merged.map(s=>[s.heading,s.anchor,s.text].filter(Boolean).join('\n')))].join('\n\n');
        existing.specRows=[...new Set([...(existing.specRows||[]),...rows])];
        // Do not make older price evidence look fresh because a new capture
        // lacks a publication date or has a different date.
        if(existing.published!==published)existing.published=null;
        existing.extractedAt=now;
        if(offerObservation)existing.offerObservation=offerObservation;
      }
      continue;
    }
    const resource=category==='Official'&&documentResource(url);
    const candidate={...offerSource,id:'candidate',optionId:option.id,identityNames,specRows:rows};
    if(resource){
      const same=sources.filter(s=>s.optionId===option.id&&s.category===category&&documentResource(s.url)===resource);
      const shape=d=>{const {sourceId,optionId,quote,...x}=d;return JSON.stringify(x);};
      const facts=src=>criteriaFor(profile||'general',options.map(o=>o.name)).flatMap(k=>sourceQuotes(src).flatMap(q=>{
        const v=supportedValue(k,q,src);return v===null?[]:[k+'|'+v];
      }));
      const currentDetails=documentDetails(candidate).map(shape);
      if(same.some(s=>{
        const old=documentDetails(s).map(shape);
        return old.length>0&&identityNames.every(n=>s.identityNames?.includes(n))&&currentDetails.every(x=>old.includes(x))&&facts(candidate).every(v=>facts(s).includes(v));
      })){
        diagnostics.push({optionId:option.id,url,status:'duplicate',reason:'Same official document resource; retained copy covers the checked measurements and configuration details'});continue;
      }
    }
    // A different regional duplicate need not appear more than once.
    if(sources.some(s=>s.optionId===option.id&&s.excerpt===excerpt))continue;
    sources.push({
      ...(catalog?{mixedCatalog:true}:{}),
      ...((local||transport)?{localIdentity:local||transport}:{}),
      id: 's' + (1+Math.max(0,...sources.map(s=>Number(/^s(\d+)$/.exec(s.id)?.[1]||0)))),
      optionId: option.id,
      title,
      url,
      excerpt,
      specRows:[...new Set(rows)], scopeSections:sections, category, model:option.name,...(category==='Official'?{identityNames}:{}), ...(profile?{purchaseProfile:profile}:{}),
      documentType:sourceRank(item,option)>=24&&(category==='Official'||category==='Provided website')?'support specification':undefined,
      retrieved: now,
      published, ...(extracted?{extractedAt:now}:{}), ...(offerObservation?{offerObservation}:{})
    });
  }
  return accepted;
}

export function alreadyCovered(job,sources,profile,options=[job.option],interests={}) {
  if (job.stage==='cached evidence' || job.stage==='offline replay') return false;
  if (profile && job.stage) {
    const rows=evaluate(options,profile,sources,new Date().toISOString(),[],{...interests,purchaseCondition:job.purchaseCondition||interests.purchaseCondition,purchaseTarget:job.purchaseTarget||interests.purchaseTarget});
    // An already verified, fresh, qualified purchase offer can avoid a repeat lookup.
    if (['price','price followup'].includes(job.stage)) {
      const priceCells=options.map(o=>rows.price?.[o.id]);
      return priceCells.every(c=>c?.priceBasis&&!c.priceBasis.includes('grade unspecified')&&Number.isFinite(c.value))&&new Set(priceCells.map(c=>c.priceBasis)).size===1;
    }
    if(['review','battery review'].includes(job.stage)&&job.performance)
      return relevantBenchmarkGroups({options,profile,sources,pairedTests:checkedBenchmarkGroups(sources)},{performanceFocus:job.performanceFocus||'daily'}).length>0;
    if(job.stage==='review' || job.stage==='owner') {
      const kind=job.stage==='review'?'Independent test':'Owner experience';
      return sources.some(s=>s.optionId===job.option.id && observations(s).some(q=>observationKind(s,q)===kind &&
        (!job.performance||/\b(?:processor|CPU|Geekbench|benchmark|single.core|multi.core)\b/i.test(q))));
    }
    const specs=Object.entries(rows).filter(([key])=>!['price','monthly','rent'].includes(key));
    // A manufacturer-only repeat cannot turn a family range into an
    // exact orderable configuration or a different battery test method.
    // Skip only manufacturer specification follow-ups, never price/review jobs.
    if(job.stage==='missing evidence'&&/\b(?:specifications?|specs|datasheet|technical details)\b/i.test(job.query)&&job.domains?.length&&job.domains.every(d=>sources.some(s=>s.optionId===job.option.id&&s.category==='Official'&&
      (new URL(s.url).hostname===d||new URL(s.url).hostname.endsWith('.'+d))))){
      const details=officialDocumentDetails(sources.filter(s=>s.optionId===job.option.id));
      const contextual=k=>details.some(d=>d.key===k||['web','video'].includes(k)&&d.key==='battery');
      if(details.length&&specs.every(([k,row])=>row[job.option.id]?.value!=null||contextual(k)))return true;
    }
    const known=specs.filter(([,row])=>row[job.option.id]?.value!=null).length;
    if(specs.some(([key,row])=>job.priorityKeys?.includes(key)&&row[job.option.id]?.value==null))return false;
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
