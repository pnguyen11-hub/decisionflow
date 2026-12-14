import { ambiguous, iPhoneModelsIn } from './domain.js';
const clean = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[-_/]+/g, ' ')
    .replace(/\s+/g, ' ');
const edition = '(?:pro\\s*max|pro\\s*xl|plus|mini|ultra|pro|lite|max|xl|fe|air)';
const editions = '(?:\\s*'+edition+')?';
const editionSuffix = new RegExp('^ '+edition+'\\b');
// Flattened storefronts can lose product names between cards. Check the
// original page before scoping, and recheck excerpts in older saved reports.
export function multipleStartingPrices(text){
  return typeof text==='string' && (text.match(/^[ \t*•#-]*(?:(?:starting +)?from|starts? at|starting at)[ \t\u00a0*]+(?:US\$|\$|USD +\$?)[ \t]*\d/gim)||[]).length>1;
}
const catalogChecks=new WeakMap();
export function mixedCatalog(source){
  if(source.mixedCatalog===true)return true;
  if(!source.model||typeof source.excerpt!=='string')return false;
  const prior=catalogChecks.get(source);
  if(prior?.excerpt===source.excerpt)return prior.mixed;
  const mixed=multipleStartingPrices(source.excerpt);
  catalogChecks.set(source,{excerpt:source.excerpt,mixed});
  return mixed;
}
const quoteRx = (s) => s.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, '\\$&');

// Derive a family from the requested name so an unlisted brand can still have distinct generations.
export function otherModel(text, name) {
  const requested = clean(name);
  // Non-numeric product and plan names can have editions too. A contiguous
  // variant suffix is different from a bare mention elsewhere on the page.
  const full=normalizedModel(name);
  if(full&&/^[a-z]/i.test(full)&&!/\d/.test(full)&&
     new RegExp('\\b'+quoteRx(full)+' '+edition+'\\b').test(normalize(String(text||''))))return true;
  const variantText=s=>clean(s).replace(/[^a-z0-9]+/g,' ');
  const generation=variantText(name).match(/\b([a-z]+\d+[a-z]*)\s+gen(?:eration)?\s*(\d+)\b(?:\s+(amd|intel|arm|snapdragon))?/i);
  if(generation){
    const family=new RegExp('\\b'+quoteRx(generation[1])+'\\s+gen(?:eration)?\\s*(\\d+)\\b(?:\\s+(amd|intel|arm|snapdragon))?','gi');
    if([...variantText(text).matchAll(family)].some(m=>m[1]!==generation[2]||generation[3]&&m[2]&&m[2]!==generation[3]))return true;
  }
  const model = requested.match(/(?:^|\s)([a-z]{2,})\s+([a-z]{0,3}\d+[a-z]?)\b/i);
  if (!model || /^(inch|macbook|pro|air|gb)$/i.test(model[1])) return false;
  const family = new RegExp(
    '\\b' + quoteRx(model[1]) + '\\s*([a-z]{0,3}\\d+[a-z]?' + editions + ')\\b',
    'gi'
  );
  const code = (x) => x.toLowerCase().replace(/\s/g, '');
  const expected = code([...requested.matchAll(family)][0]?.[1] || model[2]);
  return [...clean(text).matchAll(family)].some((m) => code(m[1]) !== expected);
}
export function evidenceBody(raw, name) {
  const body = raw.split(
    /\n(?:#{1,5}\s*)?(?:related (?:products|articles)|compare (?:all )?models|you may also like|more from|similar products|footnotes)\s*[:\n]/i
  )[0];
  if (otherModel(body, name)) return '';
  return body;
}
const normalize = (s) =>
  s
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[‐‑–—]/g, '-')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\bgen(?:eration)?\s*(\d+)\b/g,'gen $1')
    .trim();
// Generic product-type words at the end of a name are not a model variant.
export const canonicalName=name=>{
  const raw=String(name||'').trim(),stripped=raw.replace(/\s+(?:laptops?|notebooks?|smartphones?|devices?)$/i,'');
  return stripped.split(/\s+/).filter(t=>!/^(?:a|an|the)$/i.test(t)).length>=2?stripped:raw;
};
export const normalizedModel=name=>normalize(canonicalName(name));
export function matchesOption(title, name) {
  title=String(title||'').normalize('NFKC').replace(/\s+/g,' ');
  name=canonicalName(name);
  if (
    ambiguous(name) ||
    otherModel(title, name) ||
    /\b(?:case|cover|protector|accessories|replacement battery)\s+(?:for|compatible with)\b/i.test(title)
  )
    return false;
  const text = ' ' + normalize(title) + ' ';
  if (/iphone/i.test(name)) {
    const asked = iPhoneModelsIn(name),
      found = iPhoneModelsIn(title);
    if (asked.length && (!found.length || found.some((model) => model !== asked[0]))) return false;
  }
  // Generations and processor-family qualifiers must be adjacent to the
  // specified model, not borrowed from an unrelated model in the title.
  const gen=normalize(name).match(/\b([a-z]+\d+[a-z]*) gen (\d+)(?: (amd|intel|arm|snapdragon))?\b/);
  if(gen&&!new RegExp('\\b'+gen[1]+' gen '+gen[2]+(gen[3]?' '+gen[3]:'')+'\\b','i').test(text))return false;
  const terms = normalize(name)
    .split(' ')
    .filter((t) => !['the', 'a', 'an', 'inch', 'in'].includes(t));
  if (/\b(vs|versus|compared|comparison)\b/i.test(title)) return false;
  if (/\bmacbook\b/i.test(name)) {
    if (/\bair\b/i.test(title) && /\bpro\b/i.test(title) && !/M\d\s+Pro/i.test(name)) return false;
    if (/\bM\d\s+(?:Pro|Max|Ultra)\b/i.test(title) && !/\bM\d\s+(?:Pro|Max|Ultra)\b/i.test(name))
      return false;
    if (
      /\bM[1-9]\b/gi.test(name) &&
      [...title.matchAll(/\bM([1-9])\b/gi)].some((m) => !new RegExp('\\bM' + m[1] + '\\b', 'i').test(name))
    )
      return false;
    const sizes = title.match(/\b(?:13|14|15|16)(?=.?(?:inch|["″]))/gi) || [];
    if (sizes.some((s) => !new RegExp('\\b' + s + '\\b').test(name))) return false;
  }
  const editionWords = /\b(ultra|plus|mini|max|pro|premium|lite|fe|air)\b/gi;
  if (
    !/\bmacbook\b/i.test(name) &&
    /iphone|pixel|galaxy|ipad|surface/i.test(name) &&
    [...title.matchAll(editionWords)].some((m) => !new RegExp('\\b' + m[1] + '\\b', 'i').test(name))
  )
    return false;
  return terms.length>0&&terms.every((t) => text.includes(' ' + t + ' '));
}

export function confirmedDate(published, title, category, excerpt, now) {
  const date = Date.parse(published || '');
  const introduced = excerpt.match(/(?:year introduced|launched|released)\s*[: ]+\s*(20\d{2})/i);
  const plausible =
    Number.isFinite(date) &&
    date <= Date.parse(now) &&
    (!introduced || new Date(date).getUTCFullYear() >= Number(introduced[1]));
  // Evergreen spec sheets often inherit a site-wide creation or copyright date.
  const corroborated =
    category !== 'Official' ||
    !/specifications|tech specs/i.test(title) ||
    (/(?:published|updated|posted)(?:\s+(?:on|date))?\s*[: ]/i.test(excerpt) &&
      excerpt
        .split(/\n/)
        .some(
          (line) =>
            /published|updated|posted/i.test(line) &&
            line.includes(new Date(Number.isFinite(date) ? date : 0).toISOString().slice(0, 10))
        ));
  return plausible && corroborated ? new Date(date).toISOString().slice(0, 10) : null;
}

// Page relevance is weaker than claim identity: an explicitly named option
// can share a page with other options, while its individual sections stay scoped.
export function mentionsOption(text, name) {
  if (!name || ambiguous(name)) return false;
  const parts=normalizedModel(name).split(' ');
  const pattern=new RegExp('(?:^| )'+parts.map(quoteRx).join(' +')+'(?= |$)','g');
  const normalized=normalize(String(text||''));
  for (const hit of normalized.matchAll(pattern)) {
    const rest=normalized.slice(hit.index+hit[0].length);
    if (!editionSuffix.test(rest)) return true;
  }
  return false;
}

// Official aliases are grounded in this publisher's own identity and an
// explicit model-to-code association on the same page. Do not infer a
// generation or processor from a bare type code or a shop's title.
export function officialIdentityNames(item,option){
  const full=canonicalName(option.name),names=[full];
  let host;try{host=new URL(item.url).hostname.toLowerCase().split('.')}catch{return names;}
  const words=full.split(/\s+/);
  if(words.length>=3&&host.includes(words[0].toLowerCase()))names.push(words.slice(1).join(' '));
  const raw=String(item.raw_content||item.content||'').slice(0,40000);
  const lines=raw.split(/\r?\n/);
  const codePattern=/\b(?:machine\s+type|model\s+code|product\s+code|model\s+number|model\s+identifier|type|part\s+number|SKU)\s*[: ]\s*([A-Z0-9][A-Z0-9-]{2,17}(?:,\d{1,3})?)(?:\s*[,/]\s*([A-Z0-9][A-Z0-9-]{2,17}(?:,\d{1,3})?))?/i;
  for(let i=0;i<lines.length;i++){
    const line=lines[i].trim().replace(/^#{1,6}\s+|^[-*]\s+/,'').replace(/\*/g,'');
    if(line.length>180||/\b(?:other|related|compatible with|accessories|compare|vs|versus|not|except)\b/i.test(line))continue;
    if(!names.some(n=>matchesOption(line,n))||otherModel(line,full))continue;
    const direct=line.match(codePattern);
    // Explicit declaration, not just a product mention near a different
    // code in a menu, accessory document, or shopping recommendation.
    const declaration=x=>normalizedModel(x.replace(/^(?:model|product(?: name)?|device(?: name)?)\s*:\s*/i,'').replace(/[:;(,\s]+$/,''));
    const exact=names.map(normalizedModel);
    const inline=direct&&exact.includes(declaration(line.slice(0,direct.index)));
    const standalone=exact.includes(declaration(line));
    const next=lines[i+1]?.trim().replace(/^[-*]\s+/,'').replace(/\*/g,'')||'';
    const following=/^(?:machine\s+type|model\s+code|product\s+code|model\s+number|model\s+identifier|type|part\s+number|SKU)\s*:/i.test(next)?next.match(codePattern):null;
    const m=inline?direct:standalone?following:null;
    if(!m)continue;
    for(const rawCode of m.slice(1).filter(Boolean)) {
      const code=rawCode.replace(/,$/,'');
      if(/[a-z]/i.test(code)&&/\d/.test(code)&&!/^gen\d+$/i.test(code)&&!names.includes(code))names.push(code);
    }
  }
  return names.slice(0,10);
}
