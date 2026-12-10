import {criteriaFor,ambiguous} from '../public/lib/domain.js';
import {matchesOption,mentionsOption,otherModel} from '../public/lib/identity.js';
import {evaluate} from '../public/lib/evidence.js';
import {roleOf,collect,checkSourceDates} from './sources.js';
import {extractURL,maxExtractURLs} from './providers.js';
import {digest} from './cache.js';
import {signals} from './staged-analysis.js';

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
export function eligibleExtractSources(hits,options) {
  const entries=new Map();
  for(const hit of hits) for(const item of hit.results||[]){
    const url=extractURL(item?.url), title=item?.title;
    if(!url||typeof title!=='string'||poor.test(title)||/\b(?:case|cover|protector)\s+(?:for|compatible with)\b/i.test(title))continue;
    for(const option of options){
      if(ambiguous(option.name)||(!matchesOption(title,option.name)&&!mentionsOption(title,option.name)))continue;
      const path=new URL(url).pathname;
      if(otherModel(path,option.name)&&!mentionsOption(path,option.name))continue;
      const category=roleOf(url,option);
      if(!trusted.has(category))continue;
      const k=option.id+'|'+url;
      const candidate={option,url,title,category,item,retrieved:hit.retrieved};
      // Multiple queries may return the same URL. Prefer the richest existing
      // record, so duplicate snippets cannot cause an unnecessary extraction.
      if(!entries.has(k)||(item.raw_content||'').length>(entries.get(k).item.raw_content||'').length)entries.set(k,candidate);
    }
  }
  return [...entries.values()];
}

export function selectExtractTargets({options,profile,interests={},sources,hits,now,excluded=new Set()}) {
  const rows=evaluate(options,profile,sources,now),keys=criteriaFor(profile,options.map(o=>o.name));
  const ranked=[];
  for(const candidate of eligibleExtractSources(hits,options)){
    const {url,option,title,category,item}=candidate;
    if(excluded.has(url))continue;
    const raw=item.raw_content||'',snippet=item.content||'', text=title+'\n'+snippet+'\n'+raw;
    const mixed=!matchesOption(title,option.name)||otherModel(raw,option.name);
    // Search already requested raw Markdown. Only pay for a likely improvement:
    // missing/short/truncated raw content, or a mixed page with missing scoped fields.
    const incomplete=raw.length<1600||raw.length>=40000||/\[\.\.\.\]|content truncated/i.test(raw);
    if(!incomplete&&!mixed)continue;
    const expected=keys.filter(k=>{
      const cell=rows[k]?.[option.id];
      if(!cell||cell.value!==null||cell.status==='Conflict')return false;
      if(costKeys.has(k)){
        return ['Official','Provided website','Marketplace'].includes(category)&&offer.test(title+' '+new URL(url).pathname)&&
          !poor.test(title)&&!(/\b(?:review|specifications|tech specs)\b/i.test(title)&&!offer.test(title));
      }
      if(manufacturerOnly.has(k)&&category!=='Official'&&!/\bmanufacturer claims?\b/i.test(text))return false;
      if(category==='Marketplace')return ['area','lease'].includes(k)&&signals[k]?.[0].test(text);
      const commonSpec=!['commute','time','trip'].includes(k)&&
        (!['housing','service','transport','general'].includes(profile)||['area','lease','term'].includes(k));
      return !!signals[k]?.[0].test(text)||incomplete&&specification.test(title)&&commonSpec;
    });
    if(!expected.length)continue;
    // Full mixed pages are only worth one more attempt if a missing label
    // actually appears in their raw text, not just in the title or a menu.
    const missing=expected.filter(k=>incomplete||signals[k]?.[0].test(raw));
    if(!missing.length)continue;
    const prioritized=missing.some(k=>interests.priorityKeys?.includes(k)||interests.price&&costKeys.has(k));
    const score=authority[category]+missing.reduce((n,k)=>n+(interests.priorityKeys?.includes(k)||interests.price&&costKeys.has(k)?6:2),0)+Number(incomplete)*3;
    ranked.push({...candidate,missing,prioritized,score});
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

function apply(capture,targets,sources,options) {
  for(const target of targets.filter(t=>t.url===capture.url)){
    collect([{url:target.url,title:target.title,raw_content:capture.raw_content,
      published_date:capture.published_date}],target.option,capture.retrieved,sources,options,{extracted:true});
  }
  checkSourceDates(sources);
}

// Read previously obtained extracts before considering another provider call.
export async function reuseExtracts({hits,options,sources,cache,seen=new Map(),applied=new Set(),loaded=new Set(),emit=()=>{}}) {
  if(!cache)return;
  const candidates=eligibleExtractSources(hits,options);
  for(const url of new Set(candidates.map(c=>c.url))){
    if(!seen.has(url))seen.set(url,(await cache({op:'get',key:await keyFor(url)})).value);
    const saved=seen.get(url);
    if(saved?.url!==url||typeof saved.raw_content!=='string'||!saved.raw_content||!Number.isFinite(Date.parse(saved.retrieved)))continue;
    loaded.add(url);
    const pending=candidates.filter(c=>c.url===url&&!applied.has(c.option.id+'|'+url));
    if(!pending.length)continue;
    apply(saved,pending,sources,options);
    for(const c of pending)applied.add(c.option.id+'|'+url);
    emit({stage:'Cached Tavily extract',url,optionIds:candidates.filter(c=>c.url===url).map(c=>c.option.id),status:'reused',tavilyCredits:0});
  }
}

export async function applyExtractResult({response,targets,options,sources,cache,now}) {
  const urls=new Set(targets.map(t=>t.url)),seen=new Set(),captures=[];
  for(const result of response.results||[]){
    if(!urls.has(result.url)||seen.has(result.url)||typeof result.raw_content!=='string'||!result.raw_content.trim())continue;
    seen.add(result.url);
    captures.push({url:result.url,raw_content:result.raw_content.slice(0,40000),retrieved:now,
      ...(typeof result.published_date==='string'?{published_date:result.published_date.slice(0,80)}:{})});
  }
  // Persist every successful raw response before processing any of them.
  for(const capture of captures)if(cache)await cache({op:'put',key:await keyFor(capture.url),value:capture});
  for(const capture of captures)apply(capture,targets,sources,options);
  return seen.size;
}
