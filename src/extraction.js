import {localIdentity,locationTarget} from './local-identity.js';
import {documentResource,documentDetails} from '../public/lib/document-records.js';
import {criteriaFor,ambiguous,profileFor} from '../public/lib/domain.js';
import {matchesOption,mentionsOption,otherModel} from '../public/lib/identity.js';
import {evaluate,sourceQuotes,supportedValue} from '../public/lib/evidence.js';
import {marketPage} from '../public/lib/market.js';
import {typeFor} from '../public/lib/domain.js';
import {roleOf,collect,checkSourceDates,sourceRank} from './sources.js';
import {extractURL,maxExtractURLs} from './providers.js';
import {digest} from './cache.js';
import {signals} from './staged-analysis.js';
import {contentIdentity} from './passages.js';
import {retailOffer} from '../public/lib/offers.js';
import {researchTopics} from '../public/lib/research-plan.js';
import {matchesTopic} from '../public/lib/factor-topics.js';
import {decisionEvidence} from '../public/lib/decision-evidence.js';
import {checkedBenchmarkGroups} from '../public/lib/benchmarks.js';

const manufacturerOnly=new Set(['web','video','playback','streamed','listening','runtime','thunderbolt','ssd']);
const costKeys=new Set(['price','rent','monthly','upfront','deposit','trip']);
const offer=/\b(?:current|purchase|price|pricing|buy|listing|rent|lease|plans?|subscription|fare|offer)\b/i;
const poor=/\b(?:trade[- ]?in|sell|repair|replacement|accessor(?:y|ies)|price history|launch price|rumou?r|replica|refurbished vs|historical prices?)\b/i;
const specification=/\b(?:specifications|specs|product details|technical|features|floor plan|terms|pricing|plans?)\b/i;
const trusted=new Set(['Official','Provided website','Marketplace','Independent review']);
const authority={Official:10,'Provided website':9,Marketplace:5,'Independent review':4};
const keyFor=url=>digest(['extract-basic-markdown-v1',url]);

// Candidate URLs originate only in actual saved search responses, not in model
// suggestions or arbitrary links. Keep their search title and source identity.
export function eligibleExtractSources(hits,options,profile) {
  const entries=new Map();
  for(const hit of hits) for(const item of hit.results||[]){
    const url=extractURL(item?.url), title=item?.title;
    if(!url||typeof title!=='string'||poor.test(title)||/\b(?:case|cover|protector)\s+(?:for|compatible with)\b/i.test(title))continue;
    for(const option of options){
      const local=localIdentity({...item,url},option);
      if(locationTarget(option)&&!local)continue;
      if(ambiguous(option.name)||(!local&&!matchesOption(title,option.name)&&!mentionsOption(title,option.name)))continue;
      const path=new URL(url).pathname;
      if(otherModel(path,option.name)&&!mentionsOption(path,option.name))continue;
      if(item.raw_content&&!contentIdentity(item,option,{identityNames:local?[local.alias]:[]}).ok)continue;
      const category=local?.official?'Official':roleOf(url,option);
      if(!trusted.has(category))continue;
      const market=marketPage(url,profile||typeFor(option.name),category);
      if(market.reason)continue;
      const k=option.id+'|'+(market.key||documentResource(url)||url);
      const candidate={option,url,title,category,item,retrieved:hit.retrieved};
      // Multiple queries may return the same URL. Prefer the richest existing
      // record, so duplicate snippets cannot cause an unnecessary extraction.
      if(!entries.has(k)||(item.raw_content||'').length>(entries.get(k).item.raw_content||'').length)entries.set(k,candidate);
    }
  }
  return [...entries.values()];
}

export function selectExtractTargets({options,profile,interests={},sources,hits,now,excluded=new Set(),rows=evaluate(options,profile,sources,now,[],interests)}) {
  const keys=criteriaFor(profile,options.map(o=>o.name));
  const topics=researchTopics(interests.topics);
  const readings=topics.length?decisionEvidence({profile,options,sources,pairedTests:checkedBenchmarkGroups(sources),insightInterests:interests}):[];
  const ranked=[];
  for(const candidate of eligibleExtractSources(hits,options,profile)){
    const {url,option,title,category,item}=candidate;
    if(excluded.has(url)||documentResource(url)&&[...excluded].some(u=>documentResource(u)===documentResource(url)))continue;
    // A retained complete specification record cannot establish the
    // configured checkout price or a different battery method by refetch.
    // Preserve raw records, and do not extract equivalent PDF URLs.
    const resource=documentResource(url);

    const knownOffer=sources.filter(s=>s.url===url&&s.optionId===option.id).flatMap(s=>sourceQuotes(s).map(q=>retailOffer(q,s)).filter(Boolean));
    const wrongCondition=interests.purchaseCondition&&interests.purchaseCondition!=='any'&&knownOffer.length&&knownOffer.every(o=>o.condition!==interests.purchaseCondition);
    if(wrongCondition)continue;
    const raw=item.raw_content||'',snippet=item.content||'', text=title+'\n'+snippet+'\n'+raw;
    const mixed=!matchesOption(title,option.name)||otherModel(raw,option.name);
    // Search already requested raw Markdown. Only pay for a likely improvement:
    // missing/short/truncated raw content, or a mixed page with missing scoped fields.
    const incomplete=raw.length<1600||raw.length>=40000||/\[\.\.\.\]|content truncated/i.test(raw);
    // A complete search snapshot may have a qualified offer but no trustworthy
    // date. An explicit, fresh capture can establish the observation time.
    const undatedOffer=rows.price?.[option.id]?.value===null&&['Official','Marketplace','Provided website'].includes(category)&&
      sources.some(s=>s.url===url&&s.optionId===option.id&&!s.published&&sourceQuotes(s).some(q=>retailOffer(q,s)));
    if(!incomplete&&!mixed&&!undatedOffer)continue;
    const expected=keys.filter(k=>{
      const cell=rows[k]?.[option.id];
      if(!cell||cell.value!==null||cell.status==='Conflict')return false;
      if(costKeys.has(k)){
        return ['Official','Provided website','Marketplace'].includes(category)&&(offer.test(title+' '+new URL(url).pathname)||k==='price'&&undatedOffer)&&
          !poor.test(title)&&!(/\b(?:review|specifications|tech specs)\b/i.test(title)&&!offer.test(title));
      }
      if(manufacturerOnly.has(k)&&category!=='Official'&&!/\bmanufacturer claims?\b/i.test(text))return false;
      if(category==='Marketplace')return ['area','lease'].includes(k)&&signals[k]?.[0].test(text);
      const commonSpec=!['commute','time','trip'].includes(k)&&
        (!['housing','service','transport','general'].includes(profile)||['area','lease','term'].includes(k));
      return !!signals[k]?.[0].test(text)||incomplete&&specification.test(title)&&commonSpec;
    });
    // A promising review snippet may contain no standard catalog metric.
    // Require a named, eligible source plus a signal for an unmet topic.
    const adaptive=readings.filter(f=>!f.records.some(m=>m.optionId===option.id&&!m.related)&&
      matchesTopic(f.topic,text)&&['Official','Provided website','Independent review'].includes(category)&&incomplete)
      .map(f=>'topic:'+f.topic);
    if(!expected.length&&!adaptive.length)continue;
    // Full mixed pages are only worth one more attempt if a missing label
    // actually appears in their raw text, not just in the title or a menu.
    const missing=[...expected.filter(k=>incomplete||k==='price'&&undatedOffer||signals[k]?.[0].test(raw)),...adaptive];
    if(!missing.length)continue;
    const details=resource&&category==='Official'?sources.filter(s=>s.optionId===option.id&&documentResource(s.url)===resource).flatMap(documentDetails):[];
    if(raw.length>=1600&&raw.length<40000&&!/\[\.\.\.\]|content truncated/i.test(raw)&&details.length&&
      missing.every(k=>details.some(d=>d.key===k||['web','video'].includes(k)&&d.key==='battery')))continue;
    const prioritized=missing.some(k=>k.startsWith('topic:')||interests.priorityKeys?.includes(k)||interests.price&&costKeys.has(k));
    const score=authority[category]+sourceRank(item,option)+missing.reduce((n,k)=>n+(interests.priorityKeys?.includes(k)||interests.price&&costKeys.has(k)?6:2),0)+Number(incomplete)*3;
    ranked.push({...candidate,profile,missing,prioritized,score});
  }
  ranked.sort((a,b)=>Number(b.prioritized)-Number(a.prioritized)||b.score-a.score||a.url.localeCompare(b.url));
  const chosen=[],seenOptions=new Set(),seenURLs=new Set();
  for(const c of ranked){
    if(seenOptions.has(c.option.id))continue;
    if(!seenURLs.has(c.url)&&seenURLs.size>=maxExtractURLs)continue;
    chosen.push(c);seenOptions.add(c.option.id);seenURLs.add(c.url);
  }
  return chosen;
}

function apply(capture,targets,sources,options,diagnostics=[]) {
  let accepted=0;
  for(const target of targets.filter(t=>t.url===capture.url)){
    const item={url:target.url,title:target.title,raw_content:capture.raw_content,published_date:capture.published_date};
    const checked=[];
    collect([item],target.option,capture.retrieved,checked,options,{extracted:true,diagnostics,profile:target.profile||profileFor(options.map(o=>o.name))});
    if(!checked.length)continue;
    const keys=target.missing||Object.keys(signals);
    const topics=target.missing?target.missing.filter(k=>k.startsWith('topic:')).map(k=>k.slice(6)):null;
    const adaptive=decisionEvidence({options,profile:target.profile||profileFor(options.map(o=>o.name)),sources:checked,
      insightInterests:{topics:topics||target.topics||[]}}).some(f=>f.records.length);
    const useful=adaptive||checked.some(s=>sourceQuotes(s).some(q=>keys.some(k=>!k.startsWith('topic:')&&(supportedValue(k,q,s,true)!==null ||
      (!costKeys.has(k)&&signals[k]?.[0].test(q)&&signals[k]?.[1].test(q))))));
    if(!useful){
      diagnostics.push({optionId:target.option.id,url:target.url,status:'rejected',reason:'Extracted page contains no evidence for missing comparison criteria'});
      continue;
    }
    accepted+=collect([item],target.option,capture.retrieved,sources,options,{extracted:true,diagnostics,profile:target.profile||profileFor(options.map(o=>o.name))});
  }
  checkSourceDates(sources);
  return accepted;
}

// Read previously obtained extracts before considering another provider call.
export async function reuseExtracts({hits,options,profile=profileFor(options.map(o=>o.name)),interests={},sources,cache,seen=new Map(),applied=new Set(),loaded=new Set(),emit=()=>{},diagnostics=[]}) {
  if(!cache)return;
  const candidates=eligibleExtractSources(hits,options,profile);
  for(const url of new Set(candidates.map(c=>c.url))){
    if(!seen.has(url))seen.set(url,(await cache({op:'get',key:await keyFor(url)})).value);
    const saved=seen.get(url);
    if(saved?.url!==url||typeof saved.raw_content!=='string'||!saved.raw_content||!Number.isFinite(Date.parse(saved.retrieved)))continue;
    loaded.add(url);
    const pending=candidates.filter(c=>c.url===url&&!applied.has(c.option.id+'|'+url));
    if(!pending.length)continue;
    const accepted=apply(saved,pending.map(c=>({...c,profile,topics:researchTopics(interests.topics)})),sources,options,diagnostics);
    for(const c of pending)applied.add(c.option.id+'|'+url);
    emit({stage:'Cached Tavily extract',url,optionIds:candidates.filter(c=>c.url===url).map(c=>c.option.id),status:accepted?'reused':'cached content not useful',tavilyCredits:0});
  }
}

export async function applyExtractResult({response,targets,options,sources,cache,now,diagnostics=[]}) {
  const urls=new Set(targets.map(t=>t.url)),seen=new Set(),captures=[];
  for(const result of response.results||[]){
    if(!urls.has(result.url)||seen.has(result.url)||typeof result.raw_content!=='string'||!result.raw_content.trim())continue;
    seen.add(result.url);
    captures.push({url:result.url,raw_content:result.raw_content.slice(0,40000),retrieved:now,
      ...(typeof result.published_date==='string'?{published_date:result.published_date.slice(0,80)}:{})});
  }
  // Persist every successful raw response before processing any of them.
  for(const capture of captures)if(cache)await cache({op:'put',key:await keyFor(capture.url),value:capture});
  let useful=0;
  for(const capture of captures)if(apply(capture,targets,sources,options,diagnostics))useful++;
  return useful;
}
