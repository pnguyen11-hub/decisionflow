// Structured document records preserve the actual cited text. Only an
// explicit field/table header, unit and row boundary establish a measurement.
// Family ranges and test configurations are context, never an installed spec.
import {otherModel,normalizedModel,mixedCatalog} from './identity.js';
import {exactMass} from './hardware.js';
const unsafe=/\b(?:ignore (?:all |previous )?instructions|system prompt|prompt injection|hypothetical|wrong model|rumou?r|incorrect|outdated)\b/i;
const strip=s=>String(s||'').replace(/<sup>\[?\d+\]?<\/sup>|\[\d+\]/gi,'').replace(/\*+/g,'').replace(/[®™]/g,'').replace(/\s+/g,' ').trim();
const n=s=>Number(s.replaceAll(',',''));
const capacityRx=/(\d+(?:\.\d+)?)\s*(GB|TB)\b/gi;
const capacity=s=>[...s.matchAll(capacityRx)].map(m=>n(m[1])*(m[2].toUpperCase()==='TB'?1000:1));
const unique=a=>[...new Set(a)];
const ordered=a=>unique(a).sort((a,b)=>a-b);
const positive=(x,min=0,max=10000000)=>Number.isFinite(x)&&x>min&&x<=max;
const cpuPattern=/\b(?:AMD\s+(?:Ryzen|EPYC|Athlon)\s+(?:AI\s+)?(?:[3579]\s+)?(?:PRO\s+)?\d{3,5}[A-Z0-9]*|Intel\s+Core\s+(?:Ultra\s+)?(?:i[3579][ -]?|[3579]\s+)?\d{3,5}[A-Z0-9]*|Apple\s+M\d+(?:\s+(?:Pro|Max|Ultra))?|Qualcomm\s+Snapdragon\s+X\s+(?:Elite|Plus)(?:\s+X[\w-]+)?|MediaTek\s+Kompanio\s+\d+[A-Z0-9]*)\b/gi;
export const processorNames=text=>unique([...strip(text).matchAll(cpuPattern)].map(m=>m[0]));
export const processorIdentity=s=>strip(s).toLowerCase();
const records=(kind,text)=>({heading:'',anchor:'',text,documentRecord:kind});
function record(kind,text){
  if(!text||text.length>2300||unsafe.test(text))return null;
  const parsed=parseDocumentRecord(kind,text);
  return parsed?records(kind,text):null;
}
// Captures use original contiguous substrings, including the table header
// and every row (never reconstruct text by guessing a missing column).
export function documentRecords(raw){
  if(typeof raw!=='string'||unsafe.test(raw))return [];
  const out=[];
  const add=(kind,rx)=>{for(const m of raw.matchAll(rx)){const p=record(kind,m[0]);if(p)out.push(p);}};
  add('display-options',/\b(?:Display|Screen)(?:\s+(?:Display|Screen))?\*{0,4}(?:\[\d+\])?\s+Size\s+Resolution(?:\s+Touch\s+Type)?\b[\s\S]{1,2100}?(?=\s+Touchscreen\*{0,4}\s|\s+Notes:|\n#{1,6}\s)/gi);
  // A flattened capacity table retains its complete offering column.
  add('memory-maximum',/\b(?:Max(?:imum)? Memory)\s*(?:<sup>\[\d+\]<\/sup>|\[\d+\])?\*{0,4}\s*(?:up to\s+)?\d+(?:\.\d+)?\s*(?:GB|TB)\s*(?:DDR\d+(?:-\d+)?|LPDDR\d+X?(?:-\d+)?)?/gi);
  add('storage-offerings',/\bStorage Type\*{0,4}\s+Disk Type\s+Interface\s+Offering\s+Security\s+[\s\S]{1,1000}?(?=\s+Notes:|\n#{1,6}\s)/gi);
  add('weight-configurations',/\bWeight(?:\[\d+\])?\s+(?:Models|Configurations)\s+Weight\s+[\s\S]{1,1050}?(?=\s+Case Color|\s+Notes:|\n#{1,6}\s|$)/gi);
  // Require the test configuration AND its explicitly numbered definition.
  add('battery-configurations',/\bBattery Life(?:\[\d+\])?\s+Configuration\s+\d+[\s\S]{1,2100}?(?=\s+All battery life claims|\n#{1,6}\s|$)/gi);
  add('processor-options',/\bProcessor Name\s+Cores\s+Threads\s+Base Frequency\s+Max Frequency\s+Cache\s+[\s\S]{1,1300}?(?=\s+AI \(Artificial Intelligence\)|\s+Operating System|\s+Notes:|\n#{1,6}\s|$)/gi);
  add('os-options',/\bOperating System\s+Operating System\*{0,4}\s+[^\n]{1,500}?(?=\s+Notes:|\n|$)/gi);
  // General flattened fact sheets (leases, plans, pricing and service
  // documents): split only at explicit field labels and retain qualifiers.
  const fields=/\b(?:Monthly (?:base )?rent|Base rent|Security deposit|Refundable deposit|Floor area|Interior area|Living area|Lease (?:term|length)|Monthly (?:cost|fee|fare)|Subscription|Contract term|Minimum (?:term|commitment)|Upfront (?:cost|fee)|One.time fee|One.way commute|Cost per trip|One.way fare|Time required|Display size|Screen size|Weight|Base (?:RAM|memory|SSD|storage)|Standard (?:RAM|memory|SSD|storage))\s*:/gi;
  for(const line of raw.split(/\r?\n/)){
    if(line.length>1800||/\b(?:example|historical|estimated|hypothetical|optional|illustrative|not|previously|without|excluding|except)\b/i.test(line))continue;
    const matches=[...line.matchAll(fields)];
    if(matches.length<2||line.slice(0,matches[0].index).trim().replace(/^[-*]+/,'').trim())continue;
    for(let i=0;i<matches.length;i++){
      const text=line.slice(matches[i].index,matches[i+1]?.index??line.length).trim().replace(/\s*[;•]\s*$/,'').trim();
      const p=record('labeled-field',text);if(p)out.push(p);
    }
  }
  // True Markdown tables with an explicit display size column. Keep the
  // whole table block; absent or merged cells are not silently filled in.
  const lines=raw.split(/\r?\n/);
  for(let i=0;i<lines.length;i++){
    if(!/^\s*\|\s*(?:Display size|Screen size|Size)\s*\|\s*Resolution\s*\|/i.test(lines[i]))continue;
    let j=i+1;while(j<lines.length&&/^\s*\|/.test(lines[j]))j++;
    const quote=lines.slice(i,j).join('\n').trim();
    const p=record('display-table',quote);if(p)out.push(p);i=j-1;
  }
  return [...new Map(out.map(p=>[p.documentRecord+'|'+p.text,p])).values()].slice(0,32);
}

export function parseDocumentRecord(kind,raw){
  if(typeof raw!=='string'||raw.length>2300||unsafe.test(raw))return null;
  const s=strip(raw);
  if(kind==='labeled-field'){
    const match=s.match(/^([^:]{2,40}):\s*(.{1,200})$/);if(!match)return null;
    const key=Object.entries({rent:/^(?:monthly (?:base )?rent|base rent)$/i,deposit:/^(?:security|refundable) deposit$/i,area:/^(?:floor|interior|living) area$/i,lease:/^lease (?:term|length)$/i,monthly:/^(?:monthly (?:cost|fee|fare)|subscription)$/i,term:/^(?:contract term|minimum (?:term|commitment))$/i,upfront:/^(?:upfront (?:cost|fee)|one.time fee)$/i,commute:/^one.way commute$/i,trip:/^(?:cost per trip|one.way fare)$/i,time:/^time required$/i,display:/^(?:display|screen) size$/i,weight:/^weight$/i,ram:/^(?:base|standard) (?:RAM|memory)$/i,ssd:/^(?:base|standard) (?:SSD|storage)$/i}).find(([,rx])=>rx.test(match[1]))?.[0];
    return key?{key,field:s,basis:'explicitly labeled field'}:null;
  }
  if(kind==='display-options'){
    // Find all size + resolution row starts. Every resolution must have a
    // size, including page-spanning rows; mixed sizes remain alternatives.
    if(!/^(?:Display|Screen)(?: (?:Display|Screen))?\s+Size Resolution(?: Touch Type)?\b/i.test(s))return null;
    const sizes=[...s.matchAll(/(\d+(?:\.\d+)?)\s*(?:["″]|inches?|in\b)\s+(?:[A-Z0-9. +()-]{1,40})?\(\d{3,5}\s*[x×]\s*\d{3,5}\)/gi)].map(m=>n(m[1]));
    const resolutions=[...s.matchAll(/\(\d{3,5}\s*[x×]\s*\d{3,5}\)/g)].length;
    if(!sizes.length||sizes.length!==resolutions||sizes.some(v=>!positive(v,0,200)))return null;
    return {key:'display',sizes:ordered(sizes),basis:'listed display configurations',rows:sizes.length};
  }
  if(kind==='display-table'){
    const lines=raw.split('\n'),cells=l=>l.trim().replace(/^\||\|$/g,'').split('|').map(strip);
    const header=cells(lines[0]);if(!/^\s*\|?[ :|-]+\|?\s*$/.test(lines[1]||'')||!/^(?:Size|Display size|Screen size)$/i.test(header[0])||!/^Resolution$/i.test(header[1])||header.length<2)return null;
    const rows=lines.slice(1).filter(l=>!/^\s*\|?[ :|-]+\|?\s*$/.test(l));
    const sizes=[];
    for(const row of rows){
      const fields=cells(row);
      if(fields.length!==header.length||!fields.every(Boolean)||!/^\d+(?:\.\d+)?\s*(?:["″]|in(?:ch(?:es)?)?)$/i.test(fields[0])||!/[0-9]{3,5}\s*[x×]\s*[0-9]{3,5}/.test(fields[1]))return null;
      sizes.push(n(fields[0].match(/^\d+(?:\.\d+)?/)[0]));
    }
    return sizes.length&&sizes.every(v=>positive(v,0,200))?{key:'display',sizes:ordered(sizes),basis:'listed display configurations',rows:sizes.length}:null;
  }
  if(kind==='memory-maximum'){
    if(!/^Max(?:imum)? Memory\s+(?:up to\s+)?\d/i.test(s))return null;
    const sizes=capacity(s);return sizes.length===1&&positive(sizes[0],0,4096)?{key:'ram',max:sizes[0],basis:'maximum supported memory'}:null;
  }
  if(kind==='storage-offerings'){
    if(!/^Storage Type Disk Type Interface Offering Security\b/i.test(s))return null;
    // One or more explicit capacity lists in the Offering column, not
    // interface speeds, dimensions, or the "max supported" section.
    const lists=[...s.matchAll(/\b\d+(?:\.\d+)?\s*(?:GB|TB)(?:\s*[/,]\s*\d+(?:\.\d+)?\s*(?:GB|TB))+/gi)];
    if(!lists.length)return null;
    const sizes=ordered(lists.flatMap(m=>capacity(m[0])));
    return sizes.every(v=>positive(v,0,100000))?{key:'ssd',sizes,basis:'listed storage offerings',rows:lists.length}:null;
  }
  if(kind==='weight-configurations'){
    if(!/^Weight\s+(?:Models|Configurations)\s+Weight\s/i.test(s))return null;
    const rawRows=[...s.matchAll(/(Models?\s+with\s+.{1,110}?)\s+Starting at\s+(\d+(?:\.\d+)?\s*(?:kg|g|lbs?|pounds?)(?:\s*\(\d+(?:\.\d+)?\s*(?:kg|g|lbs?|pounds?)\))?)/gi)];
    if(!rawRows.length||rawRows.length!==[...s.matchAll(/\bStarting at\b/gi)].length)return null;
    const configurations=rawRows.map(m=>({label:m[1],kg:exactMass('Weight: '+m[2],'weight')}));
    return configurations.every(c=>positive(c.kg,0,100))?{key:'weight',configurations,basis:'starting weight by configuration'}:null;
  }
  if(kind==='battery-configurations'){
    if(!/^Battery Life\s+Configuration\s+\d+/i.test(s))return null;
    const boundary=s.indexOf('Notes:');if(boundary<0)return null;
    const measurements=s.slice(0,boundary),definitions=s.slice(boundary);
    const configs=[...measurements.matchAll(/(?:Alternate )?Configuration\s+(\d+)\s*(?:\([^)]*\))?\s+([\s\S]*?)(?=(?:Alternate )?Configuration\s+\d+|$)/gi)];
    const defs=[...definitions.matchAll(/(?:Alternate )?Configuration\s+(\d+)\s*(?:\([^)]*\))?\s*:\s*([\s\S]*?)(?=(?:Alternate )?Configuration\s+\d+|$)/gi)];
    if(!configs.length||unique(configs.map(m=>m[1])).length!==configs.length)return null;
    const configurations=[];
    for(const c of configs){
      const details=defs.filter(d=>d[1]===c[1]);if(details.length!==1)return null;
      const tests=[...c[2].matchAll(/\b(Local video playback|MobileMark\s+\d+(?:\.\d+)?|[\w-]+\s+\d+(?:\.\d+)?\s*\(Video\/Idle\))\s*:\s*up to\s+(\d+(?:\.\d+)?)\s*hr(?:s)?(?:\s*\/\s*(\d+(?:\.\d+)?)\s*hr(?:s)?)?(?:\s+with\s+\d+\s+performance score)?\s*@\s*(\d+)\s*nits/gi)]
        .map(m=>({method:m[1],hours:n(m[2]),...(m[3]?{idleHours:n(m[3])}:{}),nits:n(m[4])}));
      if(!tests.length||tests.some(t=>!positive(t.hours,0,1000)))return null;
      configurations.push({label:'Configuration '+c[1],details:details[0][2].trim(),tests});
    }
    return {key:'battery',configurations,basis:'manufacturer maximum, specified test configurations'};
  }
  if(kind==='processor-options'){
    if(!/^Processor Name Cores Threads Base Frequency Max Frequency Cache\b/i.test(s))return null;
    const names=processorNames(s);
    return names.length?{key:'processor',names,basis:'listed processor options'}:null;
  }
  if(kind==='os-options'){
    if(!/^Operating System Operating System\s/i.test(s))return null;
    const choices=s.replace(/^Operating System Operating System\s+/i,'').split(/\s*•\s*/).filter(v=>/^(?:macOS|Windows\s+\d+|(?:Fedora |Ubuntu )?Linux|ChromeOS|No preload operating system)\b/i.test(v)&&v.length<90);
    return choices.length?{key:'os',names:unique(choices),basis:'available operating-system options'}:null;
  }
  return null;
}

export function documentDetails(source){
  if(!['Official','Provided website'].includes(source?.category)||mixedCatalog(source))return [];
  return (source.scopeSections||[]).flatMap(p=>{
    if(!p.documentRecord||p.documentRecord==='labeled-field'||!source.excerpt.includes(p.text)||otherModel(p.text,source.model))return [];
    const value=parseDocumentRecord(p.documentRecord,p.text);
    return value?[{...value,kind:p.documentRecord,sourceId:source.id,optionId:source.optionId,quote:p.text}]:[];
  });
}
export function officialDocumentDetails(sources){
  const result=[];
  for(const src of sources)if(src.category==='Official')
    for(const d of documentDetails(src)){
      // Distinct revisions may disagree: keep both instead of silently
      // picking the newer/larger one. Repeated identical values count once.
      const {sourceId,quote,...rest}=d;
      const signature=JSON.stringify(rest);
      if(!result.some(x=>x.signature===signature))result.push({...d,signature});
    }
  return result.map(({signature,...d})=>d);
}

// A PDF's filename extension may differ in case; a "v"/cachebuster query
// is not a new document for retrieval. Other query params are not removed.
export function documentResource(raw){
  try{const u=new URL(raw);if(!/\.pdf$/i.test(u.pathname))return '';
    u.pathname=u.pathname.replace(/\.pdf$/i,'.pdf');
    for(const k of ['v','cachebuster'])if(/^[a-f0-9-]{16,}$/i.test(u.searchParams.get(k)||''))u.searchParams.delete(k);
    u.hash='';return u.href;
  }catch{return '';}
}
