import {otherModel} from './identity.js';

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
  const match=cells[1].match(rule[1]);
  if(match && key==='capacity') {
    // Lists may be printed in descending order. Only use the supported GB tiers.
    const tiers=[...cells[1].split('—')[0].matchAll(/(\d+)\s*GB\b/gi)];
    return Math.min(...tiers.map(t=>Number(t[1])));
  }
  return match ? Number(match[1]) : null;
}
