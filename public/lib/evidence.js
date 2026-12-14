import {offerMeetsTarget,storageSizes} from './research-plan.js';
import {hardwareSection,hardwareTiers} from './hardware.js';
import {parseDocumentRecord,documentDetails} from './document-records.js';
import {tableValue,rowRecordField,optionColumn} from './spec-tables.js';
import { blocks, fieldValue, storageChoices } from './grounding.js';
import { otherModel, normalizedModel, mentionsOption, mixedCatalog } from './identity.js';
import { electronicOfferSource,retailOffer } from './offers.js';
import {
  criteriaFor, iPhoneModelsIn
} from './domain.js';
// A candidate must match an entire positive statement or a labeled field.
// Test method, currency, period and configuration are part of the metric.
const number = '(\\d{1,7}(?:,\\d{3})*(?:\\.\\d{1,2})?)';
const usd = '(?:USD\\s*\\$?|US\\$\\s*)';
const patterns = {
  ram: ['(?:base|standard) (?:RAM|memory)[: ]+'+number+'\\s*GB'],
  display: ['(?:display size|screen size|diagonal display)[: ]+'+number+'(?:-inch| inches| in)',
    number+'[- ]inch \\(diagonal\\) (?:all.screen )?(?:OLED|LCD|LED|Super Retina XDR) display'],
  playback: ['video playback[: ]+up to '+number+' hours?'],
  streamed: ['video playback \\(streamed\\)[: ]+up to '+number+' hours?'],
  grams: ['weight[: ]+'+number+'\\s*(?:g|grams?)(?: \\(\\d+(?:\\.\\d+)? (?:oz|ounces?)\\))?',
    'weight[: ]+\\d+(?:\\.\\d+)? (?:oz|ounces?) \\('+number+'\\s*(?:g|grams?)\\)'],
  capacity: ['(?:base|standard|starting) (?:internal )?(?:storage|capacity)[: ]+'+number+'\\s*GB'],
  camera: ['(?:main|primary) (?:rear )?camera[: ]+'+number+'\\s*MP',
    number+'\\s*MP (?:Fusion )?Main: \\d+(?:\\.\\d+)? mm'],
  listening: ['listening time with (?:ANC|active noise cancellation) on[: ]+(?:up to )?'+number+' hours?',
    'listening time[: ]+(?:up to )?'+number+' hours? with (?:ANC|active noise cancellation) on'],
  refresh: ['native (?:panel )?refresh rate[: ]+'+number+'\\s*Hz'],
  runtime: ['typical battery life[: ]+'+number+' hours?'],
  rent: ['(?:monthly (?:base )?rent|base rent)[: ]+' + usd + number +
    '(?:\\s*(?:/\\s*(?:mo(?:nth)?|month)|per month|monthly))?'
  ],
  monthly: ['(?:monthly (?:cost|fee|fare)|subscription)[: ]+' + usd + number + '(?:\\s*(?:/mo(?:nth)?|per month))?'],
  price: ['(?:current (?:purchase |sale )?price|purchase price)[: ]+' + usd + number],
  upfront: ['(?:upfront (?:cost|fee)|one.time fee)[: ]+' + usd + number],
  deposit: ['(?:refundable |security )?deposit[: ]+' + usd + number],
  commute: ['one.way commute[: ]+' + number + '\\s*(?:min(?:utes?)?)'],
  area: ['(?:floor area|interior area|living area|floor space)[: ]+' + number + '\\s*(?:sq\\.?\\s*ft\\.?|square feet)'],
  lease: ['lease (?:length|term)[: ]+' + number + '\\s*months?'],
  term: ['(?:minimum (?:term|commitment)|contract term)[: ]+' + number + '\\s*months?'],
  trip: ['(?:one.way fare|cost per trip)[: ]+' + usd + number],
  time: ['time required[: ]+' + number + '\\s*hours?'],
  web: ['up to ' + number + ' hours (?:of )?wireless web(?: browsing)?'],
  video: ['up to ' + number + ' hours (?:of )?video streaming'],
  weight: ['weight[: ]+' + number + '\\s*kg'],
  thunderbolt: ['(one|two|three|four|[1-4]) thunderbolt 4(?: \\(usb.c\\))? ports?(?: with support for:?)?'],
  ssd: ['(?:standard|base) (?:ssd|storage)[: ]+' + number + '\\s*GB(?: SSD)?']
};
const rules = Object.fromEntries(Object.entries(patterns).map(([k, a]) => [k, a.map(p => new RegExp('^' + p + '[.:]?$',
  'i'))]));
const words = {
  one: 1,
  two: 2,
  three: 3,
  four: 4
};
export function statements(excerpt) {
  // In a camera spec, preserve the lens label and focal length as an exact source quote.
  const lensAperture = /(?<=\bmm),\s+(?=[ƒf]\/\d+(?:\.\d+)?\s+aperture\b)/i;
  return excerpt.split(/(?:[;\n|•]+|\s+\*\s+|\s+#{1,4}\s+|(?<=\.)\s+|(?<=[a-z)])\s+\*\s+|\s+\.\.\.\s+)/i).flatMap(s => s.split(lensAperture)).map(s => s
    .replace(/^[\s*#-]+/, '').trim()).filter(Boolean);
}
export function readValue(key, quote) {
  for (const rule of rules[key] || []) {
    const hit = quote.replace(/[\u2010-\u2014]/g, '-').replace(/\s+/g, ' ').match(rule);
    if (hit) {
      const v = words[hit[1].toLowerCase()] ?? Number(hit[1].replaceAll(',', ''));
      if (Number.isFinite(v) && v >= 0 && v <= 10000000) return v;
    }
  }
  return null;
}
// Exact source quote, including the model/section or column header when it
// supplies the missing context. Never turn unlabeled values into new quotes.
export const sectionCitation = s => [s.heading,s.anchor,s.text].filter(Boolean).join('\n');
const headerText=s=>s.replace(/^#{1,6}\s+/,'').replace(/[*]/g,'').replace(/\[\d+\]\(#[^)]+\)/g,'').replace(/\^\{\d+\}$/,'').replace(/\d+$/,'').trim();
const badClaim=/\b(?:ignore (?:all |previous )?instructions|prompt injection|system prompt|rumou?r|unverified|unconfirmed|hypothetical|correction|incorrect|false claim|wrong model|outdated|used to|no longer|discontinued|previously|old price|launch price|not available|not accurate|misleading|not true|was wrong)\b/i;
const strictlyPositive=new Set(['display','grams','weight','capacity','camera','playback','streamed','listening','refresh','runtime','area','web','video','ssd','ram','price']);
const manufacturerOnly=['web','video','playback','streamed','listening','runtime','thunderbolt','ssd'];
const trusted=['Official','Provided website','Marketplace','User document','Sample listing'];
const cells=line=>line.replace(/^\||\|$/g,'').split('|').map(x=>x.trim());

// Research revisits the same long passages after each result. Cache only
// tokenization of an unchanged section, never a claim or validation outcome.
const parsedSections=new WeakMap();
function fields(section){
  let parsed=parsedSections.get(section);
  if(parsed?.text!==section.text){
    parsed={text:section.text,quotes:new Set([...statements(section.text),...blocks(section.text)])};
    parsedSections.set(section,parsed);
  }
  return parsed.quotes;
}
function attributed(src,quote){
  if(!mixedCatalog(src))return true;
  // A title or heading on another line cannot establish ownership. Named
  // table columns and rows still require their full structural checks below.
  if(!quote.includes('\n')&&mentionsOption(quote,src.model)&&!otherModel(quote,src.model))return true;
  const part=scopeForQuote(src,quote);
  return !!part && part.text===quote && !!(part.rowRecord || part.column&&optionColumn(src,part));
}
export function sourceQuotes(src) {
  if(!Array.isArray(src.scopeSections)) return [...new Set([...statements(src.excerpt),...blocks(src.excerpt)])].filter(q=>attributed(src,q));
  const quotes=[];
  for(const s of src.scopeSections) {
    if(s.column||s.rowRecord||s.documentRecord) {quotes.push(s.text);continue;}
    const section=sectionCitation(s);
    if(/USD|US\$|\$/i.test(section)&&electronicOfferSource(src)&&retailOffer(section,src))quotes.push(section);
    quotes.push(...fields(s));
    if(/^(?:capacity|(?:internal )?storage(?: options)?|memory|system memory|RAM|SSD|weight|video playback(?: \(streamed\))?|display size|monthly rent)$/i.test(headerText(s.heading))&&section.length<=600) quotes.push(section);
    // A two-column field/value table preserves both the field and its unit.
    for(const line of s.text.split('\n')) if(line.startsWith('|')&&cells(line).length===2) quotes.push(line);
  }
  return [...new Set(quotes)].filter(q=>(q.length<=900 || q.length<=2300&&src.scopeSections.some(p=>p.documentRecord&&p.text===q)) && src.excerpt.includes(q)&&attributed(src,q));
}
export function scopeForQuote(src,quote) {
  if(!Array.isArray(src?.scopeSections)) return null;
  return src.scopeSections.find(s=>(s.documentRecord||s.rowRecord)&&s.text===quote)||src.scopeSections.find(s=>sectionCitation(s)===quote || (
    (s.column||s.rowRecord||s.documentRecord)?s.text===quote:s.text.includes(quote)&&
    fields(s).has(quote)
  ));
}
export function scopedStorage(src,quote) {
  const s=scopeForQuote(src,quote);
  if(!s || sectionCitation(s)!==quote || !/^(?:capacity|(?:internal )?storage(?: options)?)$/i.test(headerText(s.heading)))return [];
  const lines=s.text.split('\n').map(x=>x.replace(/^[-*\s]+/,'').replace(/\*/g,'').trim()).filter(Boolean);
  if(!lines.length||!lines.every(x=>/^\d+(?:\.\d+)?\s*(?:GB|TB)$/i.test(x)))return [];
  return storageChoices('Capacity: '+lines.join(', '));
}
// A shared capacity is a search target, never proof of stock or price.
// Re-read each official list before suggesting a specific size on reopen.
export function sharedCapacities(options,rows,sources){
  if(options.length!==2)return [];
  const lists=options.map(o=>{
    const cell=rows.capacity?.[o.id];
    if(cell?.status!=='Strong'||!Number.isFinite(cell.value))return [];
    const official=sources.filter(s=>s.optionId===o.id&&s.model===o.name&&s.category==='Official'&&!s.localIdentity?.contextOnly);
    const base=cell.claims?.find(c=>c.key==='capacity'&&c.optionId===o.id&&c.value===cell.value&&validateClaim(c,official));
    if(!base)return [];
    for(const c of cell.configurationClaims||[]){
      const src=official.find(s=>s.id===c.sourceId&&s.excerpt?.includes(c.quote));
      if(!src||!attributed(src,c.quote))continue;
      const scoped=scopedStorage(src,c.quote);
      const sizes=scoped.length?scoped:storageChoices(c.quote);
      if(sizes.includes(base.value)&&JSON.stringify(sizes)===JSON.stringify(cell.configurations))return sizes;
    }
    return [base.value];
  });
  return storageSizes.filter(size=>lists.every(list=>list.includes(size)));
}
function scopedValue(key,quote,src,proposed=false) {
  const s=scopeForQuote(src,quote);
  if(!s || !src.excerpt.includes(quote) || badClaim.test(s.heading) || badClaim.test(s.anchor)) return null;
  // Keep the complete surrounding sentence/line (negative and historical
  // qualifiers must not disappear when a short citation is selected).
  const around=s.text.split('\n').filter(line=>line.includes(quote)||quote.includes(line.trim())&&line.trim()).join('\n');
  if (badClaim.test(quote)||badClaim.test(around)||
      /\b(?:hypothetical|rumou?r|wrong model|false claim|not accurate|was wrong|unverified values)\b/i.test(s.text)) return null;
  if(s.documentRecord){
    if(!['Official','Provided website'].includes(src.category)||otherModel(quote,src.model)||s.text!==quote)return null;
    const d=parseDocumentRecord(s.documentRecord,quote);
    if(d?.field)return d.key===key&&!(key==='price'&&electronicOfferSource(src))?fieldValue(key,d.field,src.category==='Official',readValue,proposed):null;
    // A uniform display diagonal is a family-wide specification. All
    // other configuration-dependent quantities are context, not base facts.
    return key==='display'&&d?.key==='display'&&d.sizes?.length===1?d.sizes[0]:null;
  }
  if(s.rowRecord){
    if(key==='price'&&electronicOfferSource(src))return null;
    const names=[src.model,...(src.category==='Official'?src.identityNames||[]:[])];
    const field=rowRecordField(key,quote,names,normalizedModel);
    return field?fieldValue(key,field,src.category==='Official',readValue,proposed):null;
  }
  if(s.column) {
    if(key==='price'&&electronicOfferSource(src))return null;
    const selected=optionColumn(src,s);
    if(!selected||quote!==s.text)return null;
    const {label,value}=selected;
    if(badClaim.test(label+' '+value)||otherModel(label+' '+value,src.model))return null;
    const field=label+': '+value;
    return fieldValue(key,field,src.category==='Official',readValue,proposed) ??
      tableValue(key,'| '+label+' | '+value+' |');
  }
  if(s.compatibilityList||otherModel(quote,src.model)) return null;
  if(key==='price'&&electronicOfferSource(src))return retailOffer(quote,src)?.value??null;
  if(key==='display'&&proposed&&/standard rectangular shape|actual viewable area/i.test(quote)&&
      sourceQuotes(src).some(q=>q!==quote&&fieldValue('display',q,src.category==='Official',readValue)!==null))return null;
  if(['ram','ssd'].includes(key)&&src.category==='Official'&&sectionCitation(s)===quote){
    const hardware=hardwareSection(key,s.heading,s.text);
    if(hardware?.base!==null&&hardware?.base!==undefined)return hardware.base;
  }
  if(key==='capacity'&&src.category==='Official'){
    const sizes=scopedStorage(src,quote);
    if(sizes.length) return sizes[0];
  }
  if(sectionCitation(s)===quote && /^(?:weight|video playback(?: \(streamed\))?|display size|monthly rent)$/i.test(headerText(s.heading))) {
    const field=headerText(s.heading)+': '+s.text;
    return fieldValue(key,field,src.category==='Official',readValue,proposed);
  }
  if(quote.startsWith('|')&&cells(quote).length===2) {
    const [label,value]=cells(quote);
    const field=label+': '+value;
    return fieldValue(key,field,src.category==='Official',readValue,proposed) ?? tableValue(key,quote);
  }
  return fieldValue(key,quote,src.category==='Official',readValue,proposed);
}
export function validateClaim(candidate, sources) {
  const src = sources.find(s => s.id === candidate.sourceId && s.optionId === candidate.optionId);
  if (src?.localIdentity?.contextOnly) return false;
  if (!src || typeof candidate.quote !== 'string' || !candidate.quote || !src.excerpt.includes(candidate.quote) ||
      !Number.isFinite(candidate.value) || (strictlyPositive.has(candidate.key)&&candidate.value<=0)) return false;
  if(!attributed(src,candidate.quote))return false;
  if(Array.isArray(src.scopeSections)){
    const scope=scopeForQuote(src,candidate.quote);
    if(!scope)return false;
    const table=scope.column||scope.rowRecord||scope.documentRecord||candidate.quote.startsWith('|')||src.specRows?.includes(candidate.quote);
    const qualifiedTable=scope.column||scope.rowRecord||src.specRows?.includes(candidate.quote);
    if(manufacturerOnly.includes(candidate.key)&&src.category!=='Official'&&
      !(table&&/\bmanufacturer claims?\b/i.test(candidate.quote)&&tableValue(candidate.key,candidate.quote)===candidate.value)) return false;
    if(src.category==='Marketplace'&&!['price','rent','area','deposit','monthly','lease'].includes(candidate.key))return false;
    if(!trusted.includes(src.category)&&!(qualifiedTable&&['Other source','Independent review'].includes(src.category)))return false;
    return scopedValue(candidate.key,candidate.quote,src,candidate.extracted)===candidate.value;
  }
  if(candidate.key==='price'&&electronicOfferSource(src))return sourceQuotes(src).includes(candidate.quote)&&retailOffer(candidate.quote,src)?.value===candidate.value;
  if(candidate.table) return !!(src.specRows?.includes(candidate.quote) &&
    !otherModel(candidate.quote,src.model) && tableValue(candidate.key,candidate.quote)===candidate.value);
  if ((src.model && otherModel(src.excerpt,src.model)) || !trusted.includes(src.category))return false;
  if (manufacturerOnly.includes(candidate.key) && src.category !== 'Official') return false;
  if (src.category === 'Marketplace' && !['price', 'rent', 'area', 'deposit', 'monthly', 'lease'].includes(candidate.key)) return false;
  if (badClaim.test(src.excerpt)) return false;
  // Older reports do not carry model scopes: keep the conservative page-wide checks.
  if (/iPhone/i.test(src.title) && /iPhone/i.test(src.excerpt)) {
    const models = iPhoneModelsIn(src.title);
    if (new Set(models).size > 1 || iPhoneModelsIn(src.excerpt).some(model=>!models.includes(model))) return false;
  }
  const family = s => s.match(/MacBook\s+(Air|Pro)/i)?.[1].toLowerCase();
  if (family(src.title || '') && family(src.excerpt) && family(src.title || '') !== family(src.excerpt)) return false;
  const optionsInText = new Set(src.excerpt.match(/MacBook\s+(?:Air|Pro)/ig)?.map(s => s.toLowerCase()));
  if (optionsInText.size > 1 || (/\bM\d\b/i.test(src.title || '') && /\bM\d\s+(?:Pro|Max)\b/i.test(src.excerpt) && !
      /\bM\d\s+(?:Pro|Max)\b/i.test(src.title || ''))) return false;
  const exact = sourceQuotes(src).includes(candidate.quote);
  return exact && fieldValue(candidate.key,candidate.quote,src.category==='Official',readValue,candidate.extracted) === candidate.value;
}

export function supportedValue(key,quote,src,proposed=false) {
  if(src.localIdentity?.contextOnly||!/\d/.test(quote))return null;
  if(src.category==='Marketplace'&&!['price','rent','area','deposit','monthly','lease'].includes(key))return null;
  if(manufacturerOnly.includes(key)&&src.category!=='Official'&&!/\bmanufacturer claims?\b/i.test(quote))return null;
  if(!trusted.includes(src.category)&&!src.specRows?.includes(quote)&&!quote.startsWith('|'))return null;
  if(['price','monthly','rent','trip','upfront','deposit'].includes(key)&&!/USD|US\$|\$/i.test(quote))return null;
  const value=Array.isArray(src.scopeSections)?scopedValue(key,quote,src,proposed):
    src.specRows?.includes(quote)?tableValue(key,quote):fieldValue(key,quote,src.category==='Official',readValue,proposed);
  const candidate={key,quote,value,optionId:src.optionId,sourceId:src.id,
    table:!!(src.specRows?.includes(quote)||quote.startsWith('|')),extracted:proposed};
  return value!==null&&validateClaim(candidate,[src])?value:null;
}
export function freshPriceClaim(c,s,now) {
  if(!s)return false;
  const date=s.published||s.offerObservation?.quotes?.includes(c.quote)&&s.offerObservation.retrieved;
  const elapsed=Date.parse(now)-Date.parse(date);
  return Number.isFinite(elapsed)&&elapsed>=0&&elapsed<=7*86400000;
}
// Current offers are comparable only when their full purchase bases match.
// With no selected condition, choose the lowest combined matched offer; do
// not silently rank new ahead of refurbished or used.
const conditionAllowed=(offer,interests)=>(!interests.purchaseCondition||interests.purchaseCondition==='any'||offer.condition===interests.purchaseCondition)&&offerMeetsTarget(offer,interests);
function commonPriceBasis(options,sources,now,interests){
  const bases=options.map(o=>{
    const prices=new Map();
    for(const s of sources.filter(s=>s.optionId===o.id&&electronicOfferSource(s))){
      for(const quote of sourceQuotes(s)){
        const offer=retailOffer(quote,s);
        if(!offer||offer.grade==='grade unspecified'||!conditionAllowed(offer,interests)||!freshPriceClaim({quote},s,now)||supportedValue('price',quote,s)!==offer.value)continue;
        prices.set(offer.basis,Math.min(prices.get(offer.basis)??Infinity,offer.value));
      }
    }
    return prices;
  });
  const overBudget=b=>Number.isFinite(interests.localBudget)?bases.filter(map=>map.get(b)>interests.localBudget).length:0;
  return [...(bases[0]?.keys()||[])].filter(b=>bases.every(set=>set.has(b))).sort((a,b)=>
    overBudget(a)-overBudget(b)||bases.reduce((n,map)=>n+map.get(a)-map.get(b),0)||a.localeCompare(b))[0];
}
export function evaluate(options, profile, sources, now, extracted=[],interests={}) {
  const rows = {},commonBasis=commonPriceBasis(options,sources,now,interests);
  const quotes=new Map(sources.map(s=>[s,new Set([...(s.specRows||[]).filter(q=>attributed(s,q)),...sourceQuotes(s)])]));
  for (const key of criteriaFor(profile,options.map(o=>o.name))) {
    rows[key] = {};
    for (const option of options) {
      const claims = [];
      for (const s of sources.filter(s => s.optionId === option.id)) {
        for (const quote of quotes.get(s)) {
          const value=supportedValue(key,quote,s);
          if(value===null)continue;
          claims.push({key,optionId:option.id,sourceId:s.id,quote,value,
            ...(s.specRows?.includes(quote)||quote.startsWith('|')?{table:true}:{})});
        }
      }
      for (const proposal of extracted) {
        if (proposal?.key!==key || proposal.optionId!==option.id) continue;
        const claim = {...proposal, extracted:true};
        if (validateClaim(claim,sources) && !claims.some(c=>c.sourceId===claim.sourceId && c.quote===claim.quote)) claims.push(claim);
      }
      const official = claims.filter(c=>sources.find(s=>s.id===c.sourceId)?.category==='Official');
      if (official.length && !['price','rent','monthly','trip','deposit','upfront'].includes(key)) {
        const support=official.filter(c=>sources.find(s=>s.id===c.sourceId)?.documentType==='support specification');
        claims.splice(0,claims.length,...(support.length?support:official));
      }
      if(key==='price')for(let i=claims.length-1;i>=0;i--){
        const s=sources.find(s=>s.id===claims[i].sourceId);
        if(electronicOfferSource(s)){
          const offer=retailOffer(claims[i].quote,s);
          if(!offer||!conditionAllowed(offer,interests))claims.splice(i,1);
        }
      }
      // In mixed research, user notes never replace or contradict researched facts.
      if(claims.some(c=>sources.find(s=>s.id===c.sourceId)?.category!=='User document')){
        for(let i=claims.length-1;i>=0;i--)if(sources.find(s=>s.id===claims[i].sourceId)?.category==='User document')claims.splice(i,1);
      }
      const qualified=key==='price'?claims.map(c=>({claim:c,offer:retailOffer(c.quote,sources.find(s=>s.id===c.sourceId))})).filter(x=>x.offer):[];
      let alternateOffers=0;
      let alternatives=[];
      if(qualified.length){
        const fresh=qualified.filter(x=>freshPriceClaim(x.claim,sources.find(s=>s.id===x.claim.sourceId),now));
        if(fresh.length){
          const basis=commonBasis||[...fresh].sort((a,b)=>a.offer.value-b.offer.value||a.offer.basis.localeCompare(b.offer.basis))[0].offer.basis;
          const same=fresh.filter(x=>x.offer.basis===basis);
          const selected=Math.min(...same.map(x=>x.offer.value));
          // Separate sellers may legitimately quote different prices. A
          // single listing contradicting itself is not a bargain.
          const inconsistent=same.filter(x=>same.some(y=>x.claim.sourceId===y.claim.sourceId&&x.offer.value!==y.offer.value));
          const chosen=inconsistent.length?inconsistent:same.filter(x=>x.offer.value===selected);
          alternateOffers=new Set(same.map(x=>x.claim.sourceId+'|'+x.offer.value)).size;
          alternatives=fresh.filter(x=>!chosen.includes(x)).map(x=>({...x.claim,basis:x.offer.basis}));
          claims.splice(0,claims.length,...chosen.map(x=>x.claim));
        }
      }
      const bases=new Set(claims.map(c=>retailOffer(c.quote,sources.find(s=>s.id===c.sourceId))?.basis).filter(Boolean));
      const values = new Set(claims.map(c => c.value));
      let status = 'Unknown',
        reason = key==='price'&&interests.purchaseCondition&&interests.purchaseCondition!=='any'?'No current offer matching the selected '+interests.purchaseCondition+' condition.':'No matching statement with the required units.',
        value = null;
      if (values.size > 1 || bases.size>1) {
        status = 'Conflict';
        reason = bases.size>1?'The retained offers use different configurations or conditions.':'The retained sources give different values.';
      }
      if (values.size === 1 && bases.size <= 1) {
        value = claims[0].value;
        const backing = claims.map(c => sources.find(s => s.id === c.sourceId));
        const volatile = ['price', 'monthly', 'rent', 'trip', 'upfront', 'deposit'].includes(key);
        const fresh = s => s.published && Date.parse(s.published)<=Date.parse(now)&&Date.parse(now) - Date.parse(s.published) <= (key==='price'&&electronicOfferSource(s)?7:90) * 86400000;
        const dated = volatile && !(key==='price'&&bases.size?claims.some(c=>freshPriceClaim(c,sources.find(s=>s.id===c.sourceId),now)):backing.some(fresh));
        const submitted = backing.every(s => s.category === 'User document');
        const authority = backing.some(s => s.category === 'Official');
        const onlySample = backing.every(s => s.category === 'Sample listing');
        status = onlySample ? 'Sample evidence' : submitted ? 'User-provided' : dated ? 'Limited' : authority ? 'Strong' : 'Moderate';
        reason = onlySample ? 'Illustrative value from a fictional listing.' : submitted ?
          'Entered by you; not independently verified.' : dated ? 'The source date is old or unknown. Confirm the current cost.' :
          (key==='price'&&bases.size?(alternateOffers>1?'Lowest verified in-stock offer for the matching basis among '+alternateOffers+' retained offers.':'A dated or directly observed, in-stock offer with an explicit configuration, condition and market.'):authority?'An exact-model statement from the official provider.':'A matching, labeled value from a listing or submitted source.');
        if(key==='price'&&bases.size&&[...bases].some(b=>b.includes('grade unspecified'))&&!dated){status='Limited';reason='The condition category is stated, but the used/refurbished grade is unspecified. Do not assume equivalent quality.';}
        if (!dated && !submitted && !onlySample && !authority && claims.every(c=>c.table)) {
          status='Publisher-reported';
          reason='Reported in a table for this option. Check the cited row and its terms.';
        }
        if (dated && !onlySample) value = null;
      }
      const configurationClaims=[];
      if(key==='capacity') {
        for(const claim of claims.filter(c=>c.table)) {
          const scope=scopeForQuote(sources.find(s=>s.id===claim.sourceId),claim.quote);
          const valueText=scope?.column?cells(claim.quote.split('\n').at(-1))[scope.column]:claim.quote;
          const sizes=[...valueText.split('—')[0].matchAll(/(\d+)\s*GB\b/ig)].map(m=>Number(m[1])).sort((a,b)=>a-b);
          if(sizes.length>1) configurationClaims.push({sourceId:claim.sourceId,quote:claim.quote,sizes});
        }
        for(const src of sources.filter(s=>s.optionId===option.id && s.category==='Official' && (s.scopeSections || !otherModel(s.excerpt,option.name)))) {
          for(const quote of quotes.get(src)) {
            if(!src.excerpt.includes(quote) || /ignore (all|previous)|outdated|wrong model|incorrect/i.test(src.scopeSections?scopeForQuote(src,quote)?.text||quote:src.excerpt)) continue;
            const scoped=scopedStorage(src,quote);
            const sizes=scoped.length?scoped:storageChoices(quote);
            if(sizes.length>1) configurationClaims.push({sourceId:src.id,quote,sizes});
          }
        }
      }
      if(['ram','ssd'].includes(key)){
        for(const src of sources.filter(s=>s.optionId===option.id&&s.category==='Official')){
          for(const d of documentDetails(src).filter(d=>d.key===key&&d.kind==='storage-offerings')){
            configurationClaims.push({sourceId:src.id,quote:d.quote,sizes:d.sizes});
          }
          for(const section of src.scopeSections||[]){
            const quote=sectionCitation(section);
            if(!src.excerpt.includes(quote)||quote.length>900||badClaim.test(quote)||otherModel(quote,src.model)||!attributed(src,quote))continue;
            const h=hardwareSection(key,section.heading,section.text);
            if(h?.configurations.length)configurationClaims.push({sourceId:src.id,quote,sizes:h.configurations});
          }
          for(const quote of quotes.get(src)){
            if(!quote.startsWith('|'))continue;
            const scope=scopeForQuote(src,quote);
            const row=cells(quote.split('\n').at(-1));const label=row[0];
            if(!scope||!new RegExp(key==='ram'?'^(?:memory|RAM|system memory)(?: options)?$':'^(?:storage|SSD|internal storage)(?: options)?$','i').test(label)||badClaim.test(quote))continue;
            if(scope.column&&![src.model,...(src.identityNames||[])].map(normalizedModel).includes(normalizedModel(cells(quote.split('\n')[0])[scope.column])))continue;
            const sizes=hardwareTiers(row[scope.column||1]||'');
            if(sizes.length)configurationClaims.push({sourceId:src.id,quote,sizes});
          }
        }
      }
      const lists=new Set(configurationClaims.map(c=>JSON.stringify(c.sizes)));
      const selectedOffer=key==='price'&&value!==null&&bases.size===1?qualified.find(x=>x.offer.basis===[...bases][0]&&x.offer.value===value&&claims.includes(x.claim))?.offer:null;
      rows[key][option.id] = {
        status,
        ...(['capacity','ram','ssd'].includes(key) && {configurations:lists.size===1?configurationClaims[0].sizes:[],configurationClaims}),
        value,
        ...(key==='price'&&bases.size===1&&value!==null?{priceBasis:[...bases][0],priceCondition:qualified.find(x=>x.offer.basis===[...bases][0])?.offer.condition,priceConditionPreference:interests.purchaseCondition||'any',...(selectedOffer?.hardware?{purchaseConfiguration:selectedOffer.hardware}: {})}:{}),
        claims,
        ...(alternatives.length?{alternatives}:{}),
        reason
      };
    }
  }
  return rows;
}
