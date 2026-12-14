import {exactMass} from './hardware.js';
import {otherModel,normalizedModel} from './identity.js';

// Revalidate a saved column against the original header. No inference by
// position and no copying another column's measurement or qualification.
export function optionColumn(source,section){
  if(!Number.isInteger(section.column)||section.column<=0||!source.model||
    !source.excerpt.includes(section.text))return null;
  const lines=section.text.split('\n');
  if(lines.length!==3)return null;
  const [headers,separator,values]=lines.map(splitCells),i=section.column;
  const names=[source.model,...(source.category==='Official'?source.identityNames||[]:[])].map(normalizedModel);
  if(headers.length!==values.length||separator.length!==headers.length||
    !separator.every(s=>/^:?-+:?$/.test(s))||!values[0]||!values[i]||
    !names.includes(normalizedModel(headers[i]))||headers.filter(h=>names.includes(normalizedModel(h))).length!==1||
    otherModel(values[0]+' '+values[i],source.model))return null;
  return {label:values[0],value:values[i]};
}

// Keep only tables in a specification section. A sibling heading, a comparison
// table or an ambiguous column cannot supply values for the page's lead model.
export function specRows(text,name) {
  let scoped=false, safeTable=false, inTable=false;
  const rows=[], headings=[];
  for(const line of String(text||'').split('\n')) {
    const heading=line.match(/^(#{1,6})\s+(.+)/);
    if(heading) {
      headings.length=heading[1].length;
      headings[headings.length-1]=heading[2];
      scoped=headings.some(h=>/\b(?:specifications|specs)\b/i.test(h)) &&
      !headings.some(h=>otherModel(h,name) || /compar|versus|\bvs\b/i.test(h));
    } else if(!line.trim().startsWith('|') && otherModel(line,name)) scoped=false;
    if(scoped && !heading && !line.trim().startsWith('|') && headings.some(h=>h.toLowerCase().includes(name.toLowerCase()))) {
      for(const sentence of line.split(/(?<=[.!?])\s+/)) {
        if(['display','camera'].some(k=>tableValue(k,sentence)!==null)) rows.push(sentence);
      }
    }
    if(!scoped || !line.trim().startsWith('|')) { inTable=false; continue; }
    if(!inTable) { safeTable=true; inTable=true; }
    const cells=line.trim().slice(1).replace(/\|$/,'').split('|');
    if(cells.length!==2 || otherModel(line,name)) safeTable=false;
    if(safeTable && Object.keys(rules).some(key=>tableValue(key,line)!==null)) rows.push(line.trim());
  }
  return rows;
}
const rules={
  display:[/^display$/i,/^(\d+(?:\.\d+)?)[ -]inch\b/i],
  grams:[/^weight(?:\s*\/\s*size)?$/i,/^(?:\d+(?:\.\d+)? ounces\s*\/\s*)?(\d+(?:\.\d+)?)\s*(?:g|grams)\b/i],
  camera:[/^main camera$/i,/^(\d+)\s*MP\s+(?:main|fusion)\b/i],
  capacity:[/^storage$/i,/^(\d+)\s*GB(?:\s*[,/]\s*\d+\s*GB)+\s*(?:$|— not expandable)/i],
  playback:[/^(?:video playback|battery \((?:Apple|manufacturer) claims\))$/i,/(?:^|^video playback )up to (\d+) hours/i],
  streamed:[/^(?:video playback \(streamed\)|battery \((?:Apple|manufacturer) claims\))$/i,/(?:^up to |streamed video up to )(\d+) hours/i]
};
export function tableValue(key,line) {
  if(!line.startsWith('|')) {
    if(/\b(?:not|unlike|versus|reported|estimated|up to|allegedly)\b/i.test(line)) return null;
    const m=key==='display'?line.match(/^The [\w -]+ (?:uses|has) (?:an? [\w -]+ with )?a (\d+(?:\.\d+)?)-inch (?:[\w ]+ )?display\b/i):
      key==='camera'?line.match(/^The rear camera system (?:combines|includes) a (\d+)MP (?:Fusion )?Main camera\b/i):null;
    return m?Number(m[1]):null;
  }
  const rule=rules[key];
  if(!rule || !line.startsWith('|') || /rumou?r|hypothetical|estimated|shipping weight/i.test(line)) return null;
  const cells=line.split('|').slice(1,-1).map(x=>x.trim());
  if(cells.length!==2 || !rule[0].test(cells[0])) return null;
  if(['playback','streamed'].includes(key) && !/\b(?:Apple|manufacturer) claims?\b/i.test(line)) return null;
  if(key==='grams'){
    return exactMass('Weight: '+cells[1].replace(/\s*\/\s*([\d.]+\s*(?:g|grams?|kg|ounces?|oz|lbs?|pounds?))$/i,' ($1)'),'grams');
  }
  const match=cells[1].match(rule[1]);
  if(match && key==='capacity') {
    // Lists may be printed in descending order. Only use the supported GB tiers.
    const tiers=[...cells[1].split('—')[0].matchAll(/(\d+)\s*GB\b/gi)];
    return Math.min(...tiers.map(t=>Number(t[1])));
  }
  return match ? Number(match[1]) : null;
}

// Row-oriented tables: an exact option label is an identity boundary just
// like a named model column. Do not reconstruct merged/misaligned PDF cells.
const splitCells=l=>l.trim().replace(/^\||\|$/g,'').split('|').map(v=>v.trim().replace(/\*+/g,''));
const identityHeader=/^(?:model(?: name| code)?|product(?: name)?|option(?: name)?|unit(?: name| number)?|floor plan|apartment|property|plan(?: name)?|service(?: plan)?|route)$/i;
const sep=l=>/^\s*\|?[ :|-]+\|?\s*$/.test(l);
export function namedRowTable(lines, names, normalize){
  if(lines.length<3||!sep(lines[1]))return [];
  const headers=splitCells(lines[0]);
  if(!identityHeader.test(headers[0])||headers.some(h=>!h)||new Set(headers.map(h=>h.toLowerCase())).size!==headers.length)return [];
  const matching=lines.slice(2).filter(r=>{
    const c=splitCells(r);
    return c.length===headers.length&&c.every(Boolean)&&names.some(n=>normalize(n)===normalize(c[0]));
  });
  // Multiple rows for the exact same name can be distinct configurations:
  // preserve all, rather than choosing one by order.
  return matching.map(row=>({text:[lines[0],lines[1],row].join('\n'),rowRecord:true}));
}
export function rowRecordField(key,quote,names,normalize){
  const lines=quote.split('\n');
  if(lines.length!==3||!namedRowTable(lines,names,normalize).length)return null;
  const headers=splitCells(lines[0]),values=splitCells(lines[2]);
  const labels={
    rent:/^(?:monthly (?:base )?rent|base rent)$/i,monthly:/^(?:monthly (?:cost|fee|fare)|subscription)$/i,
    price:/^(?:current (?:purchase |sale )?price|purchase price)$/i,upfront:/^(?:upfront (?:cost|fee)|one.time fee|setup fee)$/i,
    deposit:/^(?:security |refundable )?deposit$/i,trip:/^(?:one.way fare|cost per trip)$/i,
    area:/^(?:floor area|interior area|living area|floor space)$/i,lease:/^lease (?:term|length)$/i,
    term:/^(?:contract term|minimum (?:term|commitment))$/i,commute:/^one.way commute$/i,time:/^time required$/i,
    display:/^(?:display size|screen size|diagonal display)$/i,weight:/^weight$/i,grams:/^weight$/i,
    ram:/^(?:base|standard|installed) (?:RAM|memory)$/i,ssd:/^(?:base|standard|installed) (?:SSD|storage)$/i
  };
  if(!labels[key])return null;
  const indexes=headers.map((h,i)=>labels[key].test(h.replace(/\s*\([^)]*\)\s*$/,''))?i:-1).filter(i=>i>0);
  if(indexes.length!==1)return null;
  const i=indexes[0],label=headers[i].replace(/\s*\([^)]*\)\s*$/,''),unit=headers[i].match(/\(([^)]+)\)\s*$/)?.[1],v=values[i];
  if(/\b(?:from|starting at|up to|approx|estimated|optional|additional|per person|dependent|varies|not|unknown)\b|\d\s*[-–—]\s*\d/i.test(v))return null;
  if(['rent','monthly','price','upfront','deposit','trip'].includes(key)){
    const allowedUnit=['rent','monthly'].includes(key)?/^USD(?:\/mo(?:nth)?)?$/i:key==='trip'?/^USD(?:\/trip)?$/i:/^USD$/i;
    if(unit&&!allowedUnit.test(unit))return null;
    if(unit&&/^(?:\$\s*)?[\d,.]+$/.test(v))return label+': USD '+v.replace(/^\$\s*/,'');
    // A dollar sign alone does not establish US currency.
    if(!/^(?:USD\s*\$?|US\$)\s*[\d,.]+(?:\s*(?:\/mo|per month))?$/i.test(v))return null;
    return label+': '+v;
  }
  if(unit&&!/^(?:sq\.?\s*ft\.?|square feet|m²|m2|sq\.? m|square meters?|months?|years?|minutes?|hours?|kg|g|lbs?|inches?|in|GB|TB)$/i.test(unit))return null;
  if(unit&&!/^[\d,.]+$/.test(v)){
    const normalization=x=>x.toLowerCase().replace(/square feet|sq\.?\s*ft\.?/g,'sqft').replace(/square meters?|sq\.?\s*m|m²|m2/g,'sqm').replace(/inches?|in\b/g,'inch').replace(/months?/g,'month').replace(/years?/g,'year').replace(/minutes?/g,'minute').replace(/hours?/g,'hour').replace(/lbs?/g,'lb').replace(/\s+/g,'');
    const explicit=v.match(/^[\d,.]+\s*(.+)$/)?.[1];
    if(!explicit||normalization(explicit)!==normalization(unit))return null;
  }
  return label+': '+v+((unit&&/^[\d,.]+$/.test(v))?' '+unit:'');
}
