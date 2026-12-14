import {topicFor,topicLabel,matchesTopic} from './factor-topics.js';
import {benchmarkCandidates,verifiedTestGroups} from './benchmarks.js';
import {replayFindings} from './observations.js';
import {optionColumn} from './spec-tables.js';
import {otherModel,mentionsOption,mixedCatalog} from './identity.js';
import {marketSources} from './market.js';
import {plainEvidence,compatibilityEvidence} from './compatibility.js';

// A reading is not a personal rating. Only a reconstructed, comparable
// measurement can be considered by the separate scoring checks.
const unsafe=/[?]|\b(?:ignore (?:all|previous|prior)|system prompt|prompt injection|outdated|incorrect|unconfirmed|not tested|hypothetical|rumou?r|wrong model|previously|affiliate|sign up|buy now|cookie|privacy policy|subscribe|estimated price|from our partners)\b/i;
const numeric=(label,value,unit,basis,comparable=false)=>({label,value:Number(value.replaceAll(',','')),unit,basis,comparable});
function published(topic,line,heading){
  const text=plainEvidence(line).replace(/^[•\s-]+/,'');
  if(/(?:^|\s)(?:not|optional|except|estimated|varies|depending|only available on)\b/i.test(text))return;
  if(topic==='smoothness'){
    const ceiling=text.match(/^(?:[\w -]+ with )?adaptive refresh rates? up to (\d{1,3})\s*Hz\.?$/i);
    if(ceiling&&+ceiling[1]>0)return numeric('Adaptive refresh ceiling',ceiling[1],'Hz','Peak rate. App support and power settings affect motion.');
    const m=text.match(/^(native (?:panel )?|maximum |adaptive )?(?:display )?refresh rate\s*:\s*(up to )?(\d{1,3})\s*Hz\.?$/i);
    if(m&&Number(m[3])>0){
      const native=/^native/i.test(m[1])&&!m[2];
      return numeric('Refresh rate',m[3],'Hz',native?'Native panel rate':'Published rate or ceiling',native);
    }
  }
  if(topic==='sunlight'||topic==='smoothness'){
    const m=text.match(/^([\d,]+)\s*nits (peak|sustained) brightness \(outdoors?\)\.?$/i)||
      text.match(/^outdoor brightness:\s*([\d,]+)\s*nits \((peak|sustained)\)\.?$/i);
    if(m&&Number(m[1].replaceAll(',',''))>0)return numeric('Outdoor brightness',m[1],'nits',m[2].toLowerCase()+' outdoors');
  }
  if(topic==='charging'){
    const m=text.match(/^(?:fast.charge capable:\s*)?(?:up to )?(\d{1,3})%\s+charge in (?:around |about )?(\d{1,3}) minutes?(?:\s?\d{1,2})? with (?:an? )?(\d{1,3})\s*W (?:adapter|charger)\b/i);
    if(m&&Number(m[1])<=100&&[m[1],m[2],m[3]].every(n=>Number(n)>0)){
      const first=text.split(/,? or \d+\s*W/i)[0];
      const method=/USB.C charging cable/i.test(first)?'wired':/MagSafe|wireless/i.test(first)?'wireless':'';
      const rated=numeric('Rated partial charge',m[2],'minutes','Target '+m[1]+'% with '+m[3]+' W adapter'+(method?' · '+method:'')+'. Check starting level and cable.');
      return {...rated,methodType:method,watts:+m[3],target:+m[1]};
    }
  }
  if(topic==='camera'){
    if(/^(?:front(?:[ -]facing)?|selfie|TrueDepth) camera$/i.test(plainEvidence(heading))){
      const front=text.match(/^(\d{1,3})\s*MP (?:[\w-]+ ){0,2}camera\.?$/i);
      if(front&&+front[1]>0)return numeric('Front camera',front[1],'MP','Sensor resolution only');
    }
    const m=text.match(/^(\d{1,3})\s*MP (?:Fusion )?(ultra[ -]?wide|front(?:.facing)? camera|telephoto)\b/i);
    if(m&&Number(m[1])>0)return numeric(m[2],m[1],'MP','Lens resolution only');
  }
}

const documentSignals={
  support:/security updates (?:until|through)|support (?:ends|until)|supported for upgrade/i,
  camera:/\d+\s*MP|macro photography|optical zoom|video recording|night mode/i,
  display:/\d+\s*%.*(?:srgb|DCI.P3)|color gamut|color space|delta E/i,
  sweat:/\bIP[X0-6][0-9]\b|sweat resistant/i,
  noise:/active noise cancellation/i,
  fees:/includ|excluded|required|per (?:person|bed|unit)|\$\d|USD/i,
  lease:/\d+ (?:month|year)|early termination|sublet|occupancy|move.in date/i,
  internet:/\d+\s*Mbps|included|fiber/i,privacy:/private|shared/i,
  amenities:/included|available|access|fees?/i,
  quota:/\d+|unlimited|per user/i,features:/includes?|supports?|requires?|available/i,
  integration:/includes?|supports?|requires?|available|compatible with/i,
  schedule:/hours|cancell?ation|weekdays|weekends|self.paced/i,learning:/hours|training required/i
};

function documentReadings(source,options,topics){
  if(!['Official','Marketplace','Provided website'].includes(source.category)||!source.model||
    typeof source.excerpt!=='string'||!Array.isArray(source.scopeSections)||source.localIdentity?.contextOnly)return [];
  // A flattened store page can lose the names between product cards. Recheck
  // saved excerpts too. A page title cannot identify which card owns a line.
  const catalog=mixedCatalog(source);
  const result=[];
  for(const part of source.scopeSections){
    if(part.documentRecord||part.rowRecord||part.compatibilityList||typeof part.text!=='string'||
      !source.excerpt.includes(part.text)||unsafe.test(part.heading)||unsafe.test(part.anchor))continue;
    const column=part.column&&optionColumn(source,part);
    if(part.column&&!column)continue;
    // A numbered footnote can wrap a charger requirement onto the next
    // line. Keep the exact span and never combine separate bullets.
    const lines=column?[column.label+': '+column.value]:part.text.split(
      source.category==='Official'?/\n(?!\s*\d{1,2} with \d{1,3}\s*W (?:adapter|charger)\b)/i:/\n/);
    for(const raw of lines){
      if(raw.length>520||unsafe.test(raw)||/^\s*(?:\||!?\[|#|>)/.test(raw)||otherModel(raw,source.model)||
        options.some(o=>o.id!==source.optionId&&mentionsOption(raw,o.name)))continue;
      if(catalog&&!column&&!mentionsOption(raw,source.model))continue;
      const entries=source.category==='Official'&&/nits\b/i.test(raw)?raw.split(';'):[raw];
      for(const entry of entries){
        const line=entry.trim(),quote=column?part.text:line;
        if(line.length<8||!source.excerpt.includes(quote))continue;
        for(const topic of topics){
          const displayContext=topic==='smoothness'&&!topics.includes('sunlight')&&/\bnits\b.*brightness \(outdoors?\)/i.test(line);
          if(!matchesTopic(topic,line)&&!displayContext&&!(topic==='camera'&&/\bMP\b|\dMP\b/i.test(line)))continue;
          const spec=source.category==='Official'&&published(topic,line,part.heading);
          if(!spec&&!matchesTopic(topic,line))continue;
          if(!spec&&(!documentSignals[topic]?.test(line)||line.length>260))continue;
          const kind=spec?'Manufacturer rating':source.category==='Official'?'Official documentation':
            source.category==='Marketplace'?'Listing terms':'Provided website';
          result.push({topic,kind,optionId:source.optionId,sourceId:source.id,quote,
            text:plainEvidence(line),...spec});
        }
      }
    }
  }
  return result;
}

const testPatterns={
  endurance:/battery (?:life|rundown|endurance|test)|runtime|endurance/i,
  charging:/charg(?:ing|e) (?:time|test)|recharge/i,sunlight:/outdoor brightness/i,
  smoothness:/refresh rate|scrolling/i,noise:/attenuation|noise cancellation/i,
  export:/export|render|encoding/i,display:/color|calibration/i,internet:/download|upload|speedtest/i,
  mic:/microphone|call quality/i,arrival:/commute|travel time/i
};
function comparableTest(topic,m){
  const method=m.method||'';
  if(topic==='endurance')return /^(?:minutes|hours)$/i.test(m.unit)&&
    /\b(?:brightness|nits|cd\/m2)\b/i.test(method)&&/\b(?:web|browsing|video|playback|workload|loop|office|mixed use)\b/i.test(method)&&!/charg/i.test(m.test);
  if(topic==='charging'){
    const range=method.match(/\b(\d+)\s*%\s*(?:to|[-–])\s*(\d+)\s*%/i);
    const watts=method.match(/\b(\d+)\s*W\b/i);
    return /^(?:minutes|seconds)$/i.test(m.unit)&&range&&Number(range[1])<Number(range[2])&&Number(range[2])<=100&&
      watts&&Number(watts[1])>0&&method.match(/\d+\s*W\b/gi).length===1&&method.match(/%/g).length===2;
  }
  if(topic==='export')return /^(?:seconds|minutes|hours)$/i.test(m.unit)&&/\b(?:project|clip|codec|export|render|preset)\b/i.test(method);
  if(topic==='noise')return /^dB$/i.test(m.unit)&&/\b(?:noise|cabin|traffic|voice|test rig)\b/i.test(method);
  return false;
}

const signature=m=>[m.optionId,m.kind,m.label,m.test,m.unit,m.value,m.basis,m.method,m.publisher].join('|');
const sameResult=(a,b)=>signature(a)===signature(b)&&a.sourceId===b.sourceId&&a.quote===b.quote;
function summarize(factor,options,records,tests){
  const key=m=>[m.label||m.test,m.unit,m.basis,m.method,m.publisher,m.sample].join('|');
  const measurements=records.filter(m=>Number.isFinite(m.value));
  const conflict=measurements.some(a=>measurements.some(b=>a.optionId===b.optionId&&key(a)===key(b)&&a.value!==b.value));
  const allCovered=options.every(o=>records.some(m=>m.optionId===o.id));
  const pair=tests.find(group=>group.length===options.length&&group.every(m=>comparableTest(factor.topic,m)&&records.some(r=>r.sourceId===m.sourceId&&r.quote===m.quote&&r.test===m.test)));
  const specs=measurements.filter(m=>m.comparable);
  const matchedSpecs=specs.length&&options.every(o=>specs.some(m=>m.optionId===o.id&&key(m)===key(specs[0])));
  const comparable=conflict?[]:pair|| (matchedSpecs?options.map(o=>specs.find(m=>m.optionId===o.id&&key(m)===key(specs[0]))):[]);
  const status=!records.length?'Missing':records.every(m=>m.related)?'Related sources only':conflict?'Conflicting results':!allCovered?'Partial evidence':pair?'Matched independent test':
    matchedSpecs?'Matched specification':measurements.length?'Conditions not matched':'Observations only';
  return {...factor,records,comparable,status,essential:factor.weight>=4||!!factor.required};
}

// Derive from the source passages again on reopen and weight changes.
// A topic match is useful for reading. It is never proof of a user rating.
export function decisionEvidence(report,settings={}){
  const {options,profile}=report;
  const factors=[];
  const add=(label,key,weight,required=false)=>{
    const topic=topicFor(label);
    if(topic&&weight>0&&!factors.some(f=>f.topic===topic))factors.push({topic,label,key,weight,required});
  };
  for(const [k,p] of Object.entries(settings.customPriorities||{}))
    add(p.label,k,settings.weights?.[k]??0,!!settings.limits?.[k]);
  for(const c of report.decisionPlan?.checks||[])add(c.label,c.key,settings.weights?.[c.key]??0);
  for(const t of report.insightInterests?.topics||[]){
    if(!settings.weights&&topicLabel(t))add(topicLabel(t),t,3);
  }
  if(!factors.length)return [];
  const eligible=marketSources(report.sources||[],profile).filter(s=>options.some(o=>o.id===s.optionId&&(!s.model||s.model===o.name)));
  const sources=eligible.filter(s=>!s.localIdentity?.contextOnly);
  const tests=verifiedTestGroups({...report,sources});
  const candidates=benchmarkCandidates(sources);
  for(const m of tests.flat())if(!candidates.some(c=>sameResult(c,m)))candidates.push(m);
  const findings=replayFindings(sources);
  const topics=factors.map(f=>f.topic);
  const docs=sources.flatMap(s=>documentReadings(s,options,topics));
  for(const m of compatibilityEvidence({sources}))docs.push({...m,topic:'apps',text:plainEvidence(m.quote)});
  for(const note of report.evidenceNotes||[]){
    const source=eligible.find(s=>s.optionId===note.optionId&&s.id===note.sourceId);
    if(!source||source.category==='User document'||!note.quote||unsafe.test(note.quote)||
      note.quote.includes('|')||!source.excerpt.includes(note.quote))continue;
    const related=source.localIdentity?.contextOnly||note.scope==='related source only';
    for(const topic of topics)if(['ownership','fees','lease'].includes(topic)&&matchesTopic(topic,note.quote))
      docs.push({...note,topic,kind:related?'Related source only':'Background only',text:plainEvidence(note.quote),related});
  }
  return factors.map(f=>{
    const pool=[
      ...candidates.filter(m=>testPatterns[f.topic]?.test(m.test)).map(m=>({...m,kind:'Test result'})),
      ...docs.filter(m=>m.topic===f.topic),
      ...findings.filter(m=>matchesTopic(f.topic,m.quote))
    ];
    const unique=new Map();
    for(const m of pool){
      const id=signature(m)+(Number.isFinite(m.value)?'':m.quote.toLowerCase());
      if(!unique.has(id))unique.set(id,m);
    }
    return summarize(f,options,[...unique.values()],tests);
  }).sort((a,b)=>Number(b.essential)-Number(a.essential)||b.weight-a.weight);
}
