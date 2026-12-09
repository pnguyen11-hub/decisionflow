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
export function validateClaim(candidate, sources) {
  const src = sources.find(s => s.id === candidate.sourceId && s.optionId === candidate.optionId);
  if(candidate.table) return !!(src?.specRows?.includes(candidate.quote) && src.excerpt.includes(candidate.quote) &&
    !otherModel(candidate.quote,src.model) && Number.isFinite(candidate.value) && tableValue(candidate.key,candidate.quote)===candidate.value);
  if (!src || (src.model && otherModel(src.excerpt,src.model)) || !['Official', 'Provided website', 'Marketplace', 'User document', 'Sample listing'].includes(src.category))
    return false;
  if (['web','video','playback','streamed','listening','runtime','thunderbolt','ssd'].includes(candidate.key) && src.category !== 'Official') return false;
  if (src.category === 'Marketplace' && !['price', 'rent', 'area', 'deposit', 'monthly', 'lease'].includes(candidate.key))
    return false;
  if (
    /\b(?:ignore (?:all |previous )?instructions|prompt injection|system prompt|rumou?r|unverified|unconfirmed|hypothetical|correction|incorrect|false claim|wrong model|outdated|used to|no longer|discontinued|previously|old price|launch price|not available|not accurate|misleading|not true|was wrong)\b/i
    .test(src.excerpt)) return false;
  // Family pages can contain several phones with different specifications.
  if (/iPhone/i.test(src.title) && /iPhone/i.test(src.excerpt)) {
    const models = iPhoneModelsIn(src.title);
    if (new Set(models).size > 1 || iPhoneModelsIn(src.excerpt).some(model=>!models.includes(model))) return false;
  }
  const family = s => s.match(/MacBook\s+(Air|Pro)/i)?.[1].toLowerCase();
  if (family(src.title || '') && family(src.excerpt) && family(src.title || '') !== family(src.excerpt)) return false;
  const optionsInText = new Set(src.excerpt.match(/MacBook\s+(?:Air|Pro)/ig)?.map(s => s.toLowerCase()));
  if (optionsInText.size > 1 || (/\bM\d\b/i.test(src.title || '') && /\bM\d\s+(?:Pro|Max)\b/i.test(src.excerpt) && !
      /\bM\d\s+(?:Pro|Max)\b/i.test(src.title || ''))) return false;
  if (typeof candidate.quote !== 'string' || !candidate.quote || !src.excerpt.includes(candidate.quote)) return false;
  const exact = statements(src.excerpt).includes(candidate.quote) || blocks(src.excerpt).includes(candidate.quote);
  return exact && fieldValue(candidate.key,candidate.quote,src.category==='Official',readValue,candidate.extracted) === candidate.value && Number.isFinite(candidate.value);
}
export function evaluate(options, profile, sources, now, extracted=[]) {
  const rows = {};
  for (const key of criteriaFor(profile,options.map(o=>o.name))) {
    rows[key] = {};
    for (const option of options) {
      const claims = [];
      for (const s of sources.filter(s => s.optionId === option.id)) {
        for (const quote of s.specRows || []) {
          const value=tableValue(key,quote);
          if(value!==null && s.excerpt.includes(quote) && !otherModel(quote,option.name))
            claims.push({key,optionId:option.id,sourceId:s.id,quote,value,table:true});
        }
        for (const quote of new Set([...statements(s.excerpt),...blocks(s.excerpt)])) {
          const value = fieldValue(key,quote,s.category==='Official',readValue);
          const claim = {
            key,
            optionId: option.id,
            sourceId: s.id,
            quote,
            value
          };
          if (value !== null && validateClaim(claim, sources)) claims.push(claim);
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
          const sizes=[...claim.quote.split('—')[0].matchAll(/(\d+)\s*GB\b/ig)].map(m=>Number(m[1])).sort((a,b)=>a-b);
          if(sizes.length>1) configurationClaims.push({sourceId:claim.sourceId,quote:claim.quote,sizes});
        }
        for(const src of sources.filter(s=>s.optionId===option.id && s.category==='Official' && !otherModel(s.excerpt,option.name))) {
          for(const quote of new Set([...statements(src.excerpt),...blocks(src.excerpt)])) {
            if(!src.excerpt.includes(quote) || /ignore (all|previous)|outdated|wrong model|incorrect/i.test(src.excerpt)) continue;
            const sizes=storageChoices(quote);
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
