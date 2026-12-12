// Normalize exact manufacturer measurements without turning optional
// configurations, maximum supported capacity, or unrelated quantities into facts.
const tidy=s=>String(s||'').normalize('NFKC').replace(/\[\d+\]\(#[^)]+\)/g,'').replace(/[*#_|]/g,' ').replace(/^[\s•-]+/,'').replace(/\s+/g,' ').trim();
const bad=/\b(?:not|never|estimated|rumou?r|up to|maximum|max(?:imum)? supported|optional|configurable|upgrade|expandable|shipping|packag(?:e|ing)|with charger|accessor|additional|range|starting at|from)\b/i;
const amount='(\\d{1,4}(?:,\\d{3})*(?:\\.\\d+)?)\\s*(GB|TB)\\b';
const qty=(n,u)=>Number(n.replaceAll(',',''))*(u.toLowerCase()==='tb'?1000:1);
const valid=n=>Number.isFinite(n)&&n>0&&n<=10000000;
export function hardwareTiers(text){
  let s=tidy(text).replace(/\.$/,'').replace(/^(?:configurable to|available (?:in|with)|(?:memory|ram|storage|ssd) options|configurations)\s*:?\s*/i,'');
  // Only a pure list of capacities, with known units. Technology names
  // may follow a value, but speeds, cache and bandwidth cannot.
  s=s.replace(/\b(?:unified memory|memory|RAM|SSD|LPDDR\d+X?(?:-\d+)?|DDR\d+(?:-\d+)?)\b/gi,'').trim();
  const matches=[...s.matchAll(new RegExp(amount,'gi'))];
  if(!matches.length||s.replace(new RegExp(amount,'gi'),'').replace(/\b(?:and|or)\b|[,/&\s]/gi,''))return [];
  return [...new Set(matches.map(m=>qty(m[1],m[2])).filter(valid))].sort((a,b)=>a-b);
}
export function hardwareField(key,quote){
  if(!['ram','ssd'].includes(key))return null;
  const s=tidy(quote).replace(/\.$/,'').replace(/^(RAM|memory|SSD|storage)\s*\((base|standard|installed)\)/i,'$2 $1');
  if(bad.test(s)||/\b(?:cache|bandwidth|speed|shared graphics|VRAM|video memory|free space|usable space|external|slots?|per second)\b/i.test(s))return null;
  const label=key==='ram'?'(?:RAM|memory|system memory|installed memory|unified memory)':'(?:SSD|storage|internal storage|solid.state drive)';
  const tech=key==='ram'?'(?:\\s*(?:unified memory|memory|RAM|LPDDR\\d+X?(?:-\\d+)?|DDR\\d+(?:-\\d+)?))?':'(?:\\s*(?:SSD|NVMe SSD|PCIe SSD|solid.state drive))?';
  const m=s.match(new RegExp('^(?:base|standard|default|installed|included|starting)\\s+'+label+'\\s*:?\\s*'+amount+tech+'$','i'));
  if(m)return valid(qty(m[1],m[2]))?qty(m[1],m[2]):null;
  return null;
}
export function hardwareSection(key,heading,text){
  const h=tidy(heading).replace(/\d+$/,'').trim();
  if(!(key==='ram'?/^(?:memory|system memory|RAM)$/i:/^(?:storage|internal storage|SSD)$/i).test(h))return null;
  const lines=text.split('\n').map(tidy).filter(Boolean);
  if(!lines.length||lines.length>12)return null;
  const explicit=lines.map(l=>hardwareField(key,l)??(/^(?:base|standard|installed|default)\s*:/i.test(l)?hardwareField(key,l.replace(':',' '+(key==='ram'?'memory':'SSD')+':')):null)).filter(v=>v!==null);
  if(new Set(explicit).size>1)return null;
  // A separate configurability label establishes the base vs upgrade
  // boundary. Never choose the smallest from an unlabeled list.
  const boundary=lines.findIndex(l=>/^(?:configurable to|available (?:in|with)|optional|upgrade options)\s*:?$/i.test(l));
  const inline=lines.findIndex(l=>/^(?:configurable to|available (?:in|with)|optional|upgrade options)\s*[: ]/i.test(l));
  const index=boundary>=0?boundary:inline;
  const before=index>=0?lines.slice(0,index):lines;
  let base=explicit[0]??null;
  if(base===null&&index>=0&&before.length===1){
    const sizes=hardwareTiers(before[0]);
    if(sizes.length===1&& !bad.test(before[0]))base=sizes[0];
  }
  // A single unlabeled capacity can establish a listed configuration,
  // but not a base on a configurable hardware family. Require clear basis.
  const choices=index>=0?lines.slice(index+(boundary>=0?1:0)).flatMap(hardwareTiers):lines.flatMap(hardwareTiers);
  const configurations=[...new Set([...(base?[base]:[]),...choices])].sort((a,b)=>a-b);
  return {base,configurations};
}
export function exactMass(quote,key){
  if(!['weight','grams'].includes(key))return null;
  const s=tidy(quote).replace(/\)\d{1,2}$/i,')').replace(/\.$/,'');
  if(bad.test(s)||/\b(?:about|around|approximately|less than|more than|battery alone|without battery)\b/i.test(s))return null;
  // Always prefer the explicitly stated metric figure over rounded imperial
  // equivalents. Reject contradictory dual units.
  const m=s.match(/^(?:(?:device |product )?weight\s*:?\s*|(?:it |the (?:device|handset|phone) )?weighs\s+)(\d+(?:\.\d+)?)\s*(kilograms?|kg|grams?|g|pounds?|lbs?|ounces?|oz)(?:\s*\((\d+(?:\.\d+)?)\s*(kilograms?|kg|grams?|g|pounds?|lbs?|ounces?|oz)\))?$/i);
  if(!m)return null;
  const mass=(n,u)=>Number(n)*(/^k/i.test(u)?1000:/^(?:o)/i.test(u)?28.349523125:/^(?:p|lb)/i.test(u)?453.59237:1);
  const a=mass(m[1],m[2]),b=m[3]?mass(m[3],m[4]):null;
  if(b!==null&&Math.abs(a-b)/Math.max(a,b)>.03)return null;
  const metric=u=>/^(?:kg|kilograms?|g|grams?)$/i.test(u||'');
  const grams=metric(m[4])?b:metric(m[2])?a:(b??a);
  return valid(grams)?Number((key==='grams'?grams:grams/1000).toFixed(key==='grams'?1:3)):null;
}
