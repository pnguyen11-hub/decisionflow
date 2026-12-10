import {tableValue} from './spec-tables.js';
import { blocks, fieldValue, storageChoices } from './grounding.js';
import { otherModel } from './identity.js';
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
  listening: ['listening time (?:with ANC on|with active noise cancellation on)[: ]+(?:up to )?'+number+' hours?'],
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
const headerText=s=>s.replace(/^#{1,6}\s+/,'').replace(/[*]/g,'').replace(/\[\d+\]\(#[^)]+\)/g,'').replace(/\d+$/,'').trim();
const badClaim=/\b(?:ignore (?:all |previous )?instructions|prompt injection|system prompt|rumou?r|unverified|unconfirmed|hypothetical|correction|incorrect|false claim|wrong model|outdated|used to|no longer|discontinued|previously|old price|launch price|not available|not accurate|misleading|not true|was wrong)\b/i;
const manufacturerOnly=['web','video','playback','streamed','listening','runtime','thunderbolt','ssd'];
const trusted=['Official','Provided website','Marketplace','User document','Sample listing'];
const cells=line=>line.replace(/^\||\|$/g,'').split('|').map(x=>x.trim());

export function sourceQuotes(src) {
  if(!Array.isArray(src.scopeSections)) return [...new Set([...statements(src.excerpt),...blocks(src.excerpt)])];
  const quotes=[];
  for(const s of src.scopeSections) {
    if(s.column) {quotes.push(s.text);continue;}
    const section=sectionCitation(s);
    quotes.push(...statements(s.text),...blocks(s.text));
    if(/^(?:capacity|(?:internal )?storage(?: options)?|weight|video playback(?: \(streamed\))?|display size|monthly rent)$/i.test(headerText(s.heading))&&section.length<=600) quotes.push(section);
    // A two-column field/value table preserves both the field and its unit.
    for(const line of s.text.split('\n')) if(line.startsWith('|')&&cells(line).length===2) quotes.push(line);
  }
  return [...new Set(quotes)].filter(q=>q.length<=900 && src.excerpt.includes(q));
}
export function scopeForQuote(src,quote) {
  if(!Array.isArray(src?.scopeSections)) return null;
  return src.scopeSections.find(s=>sectionCitation(s)===quote || (
    s.column?s.text===quote:s.text.includes(quote)&&
    (statements(s.text).includes(quote)||blocks(s.text).includes(quote))
  ));
}
export function scopedStorage(src,quote) {
  const s=scopeForQuote(src,quote);
  if(!s || sectionCitation(s)!==quote || !/^(?:capacity|(?:internal )?storage(?: options)?)$/i.test(headerText(s.heading)))return [];
  const lines=s.text.split('\n').map(x=>x.replace(/^[-*\s]+/,'').replace(/\*/g,'').trim()).filter(Boolean);
  if(!lines.length||!lines.every(x=>/^\d+(?:\.\d+)?\s*(?:GB|TB)$/i.test(x)))return [];
  return storageChoices('Capacity: '+lines.join(', '));
}
function scopedValue(key,quote,src,proposed=false) {
  const s=scopeForQuote(src,quote);
  if(!s || !src.excerpt.includes(quote) || badClaim.test(s.heading) || badClaim.test(s.anchor)) return null;
  // Keep the complete surrounding sentence/line (negative and historical
  // qualifiers must not disappear when a short citation is selected).
  const around=s.text.split('\n').filter(line=>line.includes(quote)||quote.includes(line.trim())&&line.trim()).join('\n');
  if (badClaim.test(quote)||badClaim.test(around)||
      /\b(?:hypothetical|rumou?r|wrong model|false claim|not accurate|was wrong|unverified values)\b/i.test(s.text)) return null;
  if(s.column) {
    const [header,separator,row,...rest]=quote.split('\n');
    if(rest.length||!separator||!row) return null;
    const headings=cells(header), values=cells(row);
    const normalize=x=>x.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
    if(headings.length!==values.length||normalize(headings[s.column]||'')!==normalize(src.model||'')||
      headings.filter(h=>normalize(h)===normalize(src.model||'')).length!==1) return null;
    const label=values[0],value=values[s.column];
    if(badClaim.test(label+' '+value)||otherModel(label+' '+value,src.model))return null;
    const field=label+': '+value;
    return fieldValue(key,field,src.category==='Official',readValue,proposed) ??
      tableValue(key,'| '+label+' | '+value+' |');
  }
  if(otherModel(quote,src.model)) return null;
  if(key==='display'&&proposed&&/standard rectangular shape|actual viewable area/i.test(quote)&&
      sourceQuotes(src).some(q=>q!==quote&&fieldValue('display',q,src.category==='Official',readValue)!==null))return null;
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
  if (!src || typeof candidate.quote !== 'string' || !candidate.quote || !src.excerpt.includes(candidate.quote) ||
      !Number.isFinite(candidate.value)) return false;
  if(Array.isArray(src.scopeSections)){
    const scope=scopeForQuote(src,candidate.quote);
    if(!scope)return false;
    const table=scope.column||candidate.quote.startsWith('|')||src.specRows?.includes(candidate.quote);
    const qualifiedTable=scope.column||src.specRows?.includes(candidate.quote);
    if(manufacturerOnly.includes(candidate.key)&&src.category!=='Official'&&
      !(table&&/\bmanufacturer claims?\b/i.test(candidate.quote)&&tableValue(candidate.key,candidate.quote)===candidate.value)) return false;
    if(src.category==='Marketplace'&&!['price','rent','area','deposit','monthly','lease'].includes(candidate.key))return false;
    if(!trusted.includes(src.category)&&!(qualifiedTable&&['Other source','Independent review'].includes(src.category)))return false;
    return scopedValue(candidate.key,candidate.quote,src,candidate.extracted)===candidate.value;
  }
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
  const value=Array.isArray(src.scopeSections)?scopedValue(key,quote,src,proposed):
    src.specRows?.includes(quote)?tableValue(key,quote):fieldValue(key,quote,src.category==='Official',readValue,proposed);
  const candidate={key,quote,value,optionId:src.optionId,sourceId:src.id,
    table:!!(src.specRows?.includes(quote)||quote.startsWith('|')),extracted:proposed};
  return value!==null&&validateClaim(candidate,[src])?value:null;
}
export function evaluate(options, profile, sources, now, extracted=[]) {
  const rows = {};
  for (const key of criteriaFor(profile,options.map(o=>o.name))) {
    rows[key] = {};
    for (const option of options) {
      const claims = [];
      for (const s of sources.filter(s => s.optionId === option.id)) {
        for (const quote of new Set([...(s.specRows||[]),...sourceQuotes(s)])) {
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
      if (official.length && !['price','rent','monthly','trip','deposit','upfront'].includes(key)) claims.splice(0,claims.length,...official);
      const values = new Set(claims.map(c => c.value));
      let status = 'Unknown',
        reason = 'No matching statement with the required units.',
        value = null;
      if (values.size > 1) {
        status = 'Conflict';
        reason = 'The retained sources give different values.';
      }
      if (values.size === 1) {
        value = claims[0].value;
        const backing = claims.map(c => sources.find(s => s.id === c.sourceId));
        const volatile = ['price', 'monthly', 'rent', 'trip', 'upfront', 'deposit'].includes(key);
        const fresh = s => s.published && Date.parse(now) - Date.parse(s.published) <= 90 * 86400000;
        const dated = volatile && !backing.some(fresh);
        const submitted = backing.every(s => s.category === 'User document');
        const authority = backing.some(s => s.category === 'Official');
        const onlySample = backing.every(s => s.category === 'Sample listing');
        status = onlySample ? 'Sample evidence' : (dated || submitted) ? 'Limited' : authority ? 'Strong' : 'Moderate';
        reason = onlySample ? 'Illustrative value from a fictional listing.' : dated ?
          'The source date is old or unknown. Confirm the current cost.' : submitted ?
          'This is a user-reviewed entry. Its publisher has not been independently confirmed.' : authority ?
          'An exact-model statement from the official provider.' :
          'A matching, labeled value from a listing or submitted source.';
        if (!authority && claims.every(c=>c.table)) {
          status='Publisher-reported';
          reason='Reported in a model-specific specification table. Check the original manufacturer specification.';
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
          for(const quote of sourceQuotes(src)) {
            if(!src.excerpt.includes(quote) || /ignore (all|previous)|outdated|wrong model|incorrect/i.test(src.scopeSections?scopeForQuote(src,quote)?.text||quote:src.excerpt)) continue;
            const scoped=scopedStorage(src,quote);
            const sizes=scoped.length?scoped:storageChoices(quote);
            if(sizes.length>1) configurationClaims.push({sourceId:src.id,quote,sizes});
          }
        }
      }
      const lists=new Set(configurationClaims.map(c=>JSON.stringify(c.sizes)));
      rows[key][option.id] = {
        status,
        ...(key==='capacity' && {configurations:lists.size===1?configurationClaims[0].sizes:[],configurationClaims}),
        value,
        claims,
        reason
      };
    }
  }
  return rows;
}
