import {matchesOption,otherModel,normalizedModel} from '../public/lib/identity.js';
import {processorNames,processorIdentity,documentDetails} from '../public/lib/document-records.js';
const bad=/\b(?:ignore (?:all|previous)|system prompt|hypothetical|wrong model|estimated|rumou?r)\b/i;
const strip=s=>String(s||'').replace(/[*#]/g,'').trim();
const codeRx=/^[A-Z0-9][A-Z0-9,-]{2,19}$/i;
const literal=(x)=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const codesOf=s=>[...(s.identityNames||[])].filter(n=>codeRx.test(n)&&/[a-z]/i.test(n)&&/\d/.test(n));
export function officialBenchmarkIdentity(sources,option){
  const official=sources.filter(s=>s.optionId===option.id&&s.category==='Official');
  const processors=[...new Set(official.flatMap(s=>{
    const names=documentDetails(s).filter(d=>d.key==='processor').flatMap(d=>d.names);
    const exact=(s.scopeSections||[]).filter(p=>/^(?:#{1,6}\s*)?(?:chip|processor|CPU)(?:\s*\d*)$/i.test(p.heading||'')&&p.text.length<1600)
      .flatMap(p=>processorNames(p.text));
    return [...names,...exact];
  }).map(processorIdentity))];
  const codes=[...new Set(official.flatMap(codesOf))].filter(c=>!sources.some(s=>s.optionId!==option.id&&s.category==='Official'&&codesOf(s).some(x=>x.toLowerCase()===c.toLowerCase())));
  const aliases=[...new Set([option.name,...official.flatMap(s=>(s.identityNames||[]).filter(n=>!codeRx.test(n)))])];
  return {processors,codes,aliases};
}
function processorAllowed(cpu,identity,option){
  const names=processorNames(cpu);
  if(names.length!==1||processorIdentity(names[0])!==processorIdentity(cpu))return false;
  const exact=processorIdentity(cpu);
  // Explicit CPU in the requested name, or validated manufacturer CPU list.
  const fromName=processorNames(option.name).map(processorIdentity);
  return fromName.length?fromName.includes(exact):identity.processors.includes(exact);
}
export function readAggregate(quote){
  // Explicit model, CPU, scores, version and aggregation statement in
  // one primary result paragraph, not a chart of other products.
  const m=quote.match(/^The (.{4,110}?) with an? (.{4,80}?) processor scores ([\d,]+) for single-core performance and ([\d,]+) for multi-core performance in the Geekbench (\d+(?:\.\d+)*) CPU Benchmark\. These scores are the average of ([\d,]+) user results uploaded to the Geekbench Browser\.$/i);
  if(!m)return null;
  const [single,multi,samples]=[m[3],m[4],m[6]].map(v=>Number(v.replaceAll(',','')));
  if(![single,multi,samples].every(v=>Number.isFinite(v)&&v>0&&v<=1e8))return null;
  return {model:m[1],cpu:m[2],single,multi,version:m[5],samples};
}
function hasExactCode(raw,code){
  // Exact, explicitly labelled code in the same result block.
  return new RegExp('(?:^|\\n)\\s*(?:\\|\\s*)?(?:Model Identifier|Model Code|Machine Type|Model Number|Model)\\s*(?:\\||:)\\s*'+literal(code)+'\\s*(?:\\||$)','im').test(raw);
}
export function benchmarkIdentitySection(item,option,sources){
  let u;try{u=new URL(item.url)}catch{return null;}
  if(u.hostname!=='browser.geekbench.com'||!/^\/(?:macs\/[^/]+|v\d+\/cpu\/\d+)\/?$/.test(u.pathname))return null;
  const raw=String(item.raw_content||item.content||'').slice(0,16000);
  if(!raw||bad.test(raw))return null;
  const identity=officialBenchmarkIdentity(sources,option);
  if(!identity.processors.length&&!processorNames(option.name).length)return null;
  const primary=raw.slice(0,4000);
  if(/^\/macs\//.test(u.pathname)){
    const quote=primary.split(/\n+/).map(x=>x.trim()).find(l=>readAggregate(l));
    const d=quote&&readAggregate(quote);
    if(!d||!normalizedModel(item.title||'').includes(normalizedModel(d.model||''))||otherModel(item.title||'',option.name)||!processorAllowed(d.cpu,identity,option)||otherModel(d.model+' '+d.cpu,option.name))return null;
    if(!identity.aliases.some(a=>matchesOption(d.model+' '+d.cpu,a)))return null;
    return {heading:'',anchor:'',text:quote,benchmarkRecord:'explicit aggregate',processor:d.cpu,configurationSpecific:identity.processors.length>1};
  }
  const end=primary.search(/\n#{1,3}\s+(?:Single.Core Performance|Multi.Core Performance|Related Results)\b/i);
  const quote=(end>0?primary.slice(0,end):primary).trim();
  if(quote.length>2000||otherModel(quote,option.name))return null;
  const cpuLine=quote.split('\n').map(strip).find(l=>/^(?:\|\s*)?(?:CPU|Processor)\s*(?:\||:)/i.test(l));
  if(!cpuLine)return null;
  const cpu=cpuLine.replace(/^(?:\|\s*)?(?:CPU|Processor)\s*(?:\||:)\s*/i,'').replace(/\|.*$/,'').trim();
  if(!processorAllowed(cpu,identity,option)||!identity.codes.some(c=>hasExactCode(quote,c)))return null;
  const code=identity.codes.find(c=>hasExactCode(quote,c));
  return {heading:'',anchor:'',text:quote,benchmarkRecord:'code-matched individual',processor:cpu,modelCode:code,configurationSpecific:true};
}
