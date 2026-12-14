import {publicURL} from './domain.js';
import {mentionsOption,normalizedModel} from './identity.js';
import {independentDomains} from './research-plan.js';
import {replayFindings} from './observations.js';
import {verifiedTestGroups} from './benchmarks.js';

// Keep contextual comparisons outside the per-option excerpts used for
// facts, AI input and scoring. Re-read the original labels on every replay.
const blocked=/\b(?:ignore (?:all|previous|prior)|system prompt|prompt injection|advertisement|sponsored|hypothetical|rumou?rs?|unconfirmed|incorrect|not tested|wrong model|simulated|estimated|predicted|leaked|outdated|retracted)\b/i;
const cells=line=>line.slice(1,-1).split('|').map(c=>c.replaceAll('**','').trim());
const pairOrder=(names,options)=>{
  // Preserve plus signs and decimal points that can distinguish editions.
  const key=n=>normalizedModel(n.normalize('NFKC').replaceAll('+',' plus ').replace(/(\d)\.(?=\d)/g,'$1 point '));
  const order=options.map(o=>names.findIndex(n=>key(n)===key(o.name)));
  return order.every(i=>i>=0)&&new Set(order).size===2?order:null;
};
const time=v=>/^\d{1,3}:[0-5]\d$/.test(v)?Number(v.split(':')[0])*60+Number(v.slice(-2)):null;
const number=v=>/^\d{1,4}(?:\.\d{1,3})?$/.test(v)?Number(v):null;
const tableFields=[
  [/^battery (?:life|runtime) \(hrs?:mins?\)$/i,'endurance','Battery drain test','minutes',time],
  [/^(?:display )?refresh rate$/i,'smoothness','Reported refresh rate','Hz',v=>number(v.match(/^(\d{1,3})\s*Hz$/i)?.[1])],
  [/^(?:3DMark )?Wild\s?Life [A-Za-z ]{1,32} \(fps\)$/i,'graphics','','fps',number],
  [/^(?:Adobe )?Premiere Rush \(mins?:secs?\)$/i,'export','','seconds',time]
];
function readPassage(q,options){
  if(typeof q!=='string'||q.length>550||blocked.test(q)||/[?<>]/.test(q))return [];
  if(q.startsWith('|')){
    const lines=q.split('\n');
    if(lines.length!==2||lines.some(l=>!l.endsWith('|')||!l.startsWith('|')||cells(l).length!==3))return [];
    const [header,row]=lines.map(cells);
    if(!/^(?:row 0 - cell 0|model|device|test)?$/i.test(header[0]))return [];
    const order=pairOrder(header.slice(1),options);
    if(!order)return [];
    const values=order.map(i=>row[i+1]);
    if(/^Geekbench(?: \d+)? \(single[ -]core\s*\/\s*multi[ -]?core\)$/i.test(row[0])){
      const scores=values.map(v=>v.match(/^(\d{1,3}(?:,\d{3})+|\d{1,6})\s*\/\s*(\d{1,3}(?:,\d{3})+|\d{1,6})$/));
      if(scores.some(m=>!m))return [];
      return ['single core','multi core'].map((key,i)=>({topic:'cpu',label:row[0].split(' (')[0]+' '+key,
        unit:'points',values:scores.map(m=>Number(m[i+1].replaceAll(',','')))}));
    }
    const entry=tableFields.find(([rx])=>rx.test(row[0]));
    if(!entry)return [];
    const [,topic,label,unit,parse]=entry;
    return [{topic,label:label||row[0].split(' (')[0],unit,values:values.map(parse)}];
  }
  // Two explicit subjects, a single first-person method and exact runtimes.
  // Never assign a pronoun or an abbreviated model name to a test result.
  const m=q.match(/^In our battery (?:rundown|life|drain) test, (?:which involves |using )([a-z\d %.-]{5,100}), we found (?:the )?(.{2,100}?) lasted (?:an impressive )?(\d{1,3}) hours? and (\d{1,2}) minutes?\. (?:In comparison, |By comparison, )?(?:the )?(.{2,100}?) lasted (\d{1,3}) hours? and (\d{1,2}) minutes?\.$/i);
  if(!m||!/\b(?:brightness|nits)\b/i.test(m[1])||!/\b(?:video|browsing|streaming|playback)\b/i.test(m[1])||
    /\b(?:different|except|estimated|not|versus)\b/i.test(m[1]))return [];
  const order=pairOrder([m[2],m[5]],options);
  if(!order||+m[4]>=60||+m[7]>=60)return [];
  return [{topic:'endurance',label:'Battery rundown',method:m[1],unit:'minutes',
    values:order.map(i=>Number(m[3+i*3])*60+Number(m[4+i*3]))}];
}

// Some publishers wrap the real header in an empty Markdown header.
// Keep each verbatim header and field separately, without inventing a
// separator, moving values across columns or accepting a price from it.
export function reviewPassages(raw,options){
  if(options.length!==2||typeof raw!=='string'||/ignore (?:all |previous )?instructions|system prompt|prompt injection/i.test(raw))return [];
  const passages=new Set();
  const keep=q=>{if(readPassage(q,options).some(m=>m.values.every(v=>Number.isFinite(v)&&v>0)))passages.add(q);};
  let heading='';
  for(const block of raw.slice(0,40000).split(/\r?\n\s*\r?\n/)){
    const text=block.trim();
    if(/^#/.test(text))heading=text;
    if(blocked.test(heading)||blocked.test(text)||/\b(?:related products|you may also like)\b/i.test(heading))continue;
    if(/^In our battery /i.test(text)){
      const two=text.split(/(?<=[.!?])\s+/).slice(0,2).join(' ');
      if(text.startsWith(two))keep(two);
    }
    if(!text.startsWith('|')||text.length>4000)continue;
    const lines=text.split(/\r?\n/).map(l=>l.trim());
    if(lines.length<3||lines.some(l=>!/^\|[^|]*\|[^|]*\|[^|]*\|$/.test(l))||
      !cells(lines[1]).every(c=>/^:?-+:?$/.test(c)))continue;
    const blank=cells(lines[0]).every(v=>!v);
    const header=lines[blank?2:0],rows=lines.slice(blank?3:2);
    if(rows.some(l=>!cells(l)[0]||options.some(o=>mentionsOption(l,o.name))))continue;
    for(const row of rows)keep(header+'\n'+row);
  }
  return [...passages].slice(0,12);
}

// Count an editorial page once across both options. Regional copies of the
// same article can have different record IDs, paths and edition suffixes.
const publication=url=>{
  const host=new URL(url).hostname.replace(/^www\./,'');
  return independentDomains.map(d=>d.slice(4)).find(d=>host===d||host.endsWith('.'+d))||host;
};
function article(s){
  const path=new URL(s.url).pathname.split('/').filter(Boolean).at(-1);
  return publication(s.url)+'/'+(path?.length>=20?path:s.title?.split(/\s+[|–-]\s+/)[0]||s.url);
}
export function sourceSummary(r){
  const records=r.sources.filter(s=>publicURL(s.url)&&!s.localIdentity?.contextOnly&&
    r.options.some(o=>s.optionId===o.id&&s.model===o.name));
  const used=new Set([...reviewComparisons(r).flatMap(m=>m.refs),
    ...verifiedTestGroups(r).flat().map(m=>m.sourceId),...replayFindings(records).map(m=>m.sourceId)]);
  const reviews=records.filter(s=>s.category==='Independent review'&&used.has(s.id));
  return {urls:new Set(r.sources.map(s=>publicURL(s.url)).filter(Boolean)).size,
    articles:new Set(reviews.map(article)).size,publishers:new Set(reviews.map(s=>publication(s.url))).size};
}

export function reviewComparisons(r){
  if(r.mode!=='live'||r.highStakes||r.options.length!==2)return [];
  const reviews=(r.sources||[]).filter(s=>s.category==='Independent review'&&!s.localIdentity?.contextOnly&&
    Number.isFinite(Date.parse(s.retrieved))&&
    Array.isArray(s.reviewPassages)&&s.reviewPassages.length<=12&&publicURL(s.url)&&r.options.every(o=>mentionsOption(s.title,o.name)));
  const rows=[];
  for(const url of new Set(reviews.map(s=>s.url))){
    const publisher=publication(url);
    if(!independentDomains.some(d=>publisher===d.slice(4)))continue;
    const pair=r.options.map(o=>reviews.find(s=>s.url===url&&s.optionId===o.id&&s.model===o.name));
    if(pair.some(s=>!s||s.title!==pair[0].title||s.retrieved!==pair[0].retrieved)||pair[0].id===pair[1].id)continue;
    for(const q of pair[0].reviewPassages){
      if(!pair[1].reviewPassages.includes(q))continue;
      for(const m of readPassage(q,r.options)){
        if(m.values.every(v=>Number.isFinite(v)&&v>0))
          rows.push({...m,quote:q,publisher,refs:pair.map(s=>s.id)});
      }
    }
  }
  // Never count a regional mirror twice. Disagreeing rows remain ambiguous.
  const unique=new Map();
  for(const row of rows){
    const key=row.publisher+'|'+row.label.toLowerCase();
    if(!unique.has(key))unique.set(key,row);
    else if(unique.get(key)?.quote!==row.quote)unique.set(key,null);
  }
  return [...unique.values()].filter(Boolean);
}

export function duration(minutes){
  const h=Math.floor(minutes/60),m=minutes%60;
  return [h&&h+' h',m&&m+' min'].filter(Boolean).join(' ')||'0 min';
}
export function reviewLimit(m){
  if(m.topic==='endurance')return m.method?
    'Workload · '+m.method+'. '+(/full brightness/i.test(m.method)?'Full brightness can differ between devices.':'Check whether the actual screen brightness was matched.'):
    'The table gives elapsed time without a complete workload and brightness setting.';
  if(m.topic==='smoothness')return 'A reported rate can be a ceiling. Apps and power settings affect motion.';
  if(m.topic==='export')return 'Clip, preset and repeated runs are unconfirmed.';
  if(m.topic==='graphics')return 'A graphics test cannot predict the frame rate in every game.';
  return 'Test configuration is incomplete. CPU scores cannot establish how quickly everyday apps open.';
}
