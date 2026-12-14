import {otherModel} from './identity.js';
import {observations} from './observations.js';
import {optionColumn} from './spec-tables.js';
// Pair only complete observations with the same publisher, test, units and stated conditions.
export function benchmarkPairs(proposals, sources) {
  const groups = new Map();
  for (const p of (Array.isArray(proposals) ? proposals : []).slice(0, 24)) {
    const src = sources.find(
      (s) => s.id === p?.sourceId && s.optionId === p?.optionId && s.category === 'Independent review'
    );
    if (
      !src ||
      typeof p.quote !== 'string' ||
      p.quote.length > 300 ||
      typeof p.test !== 'string' ||
      p.test.length < 4 ||
      !Number.isFinite(p.value) ||
      p.value <= 0 ||
      !['hours', 'minutes', 'points', 'fps', 'ms'].includes(p.unit)
    )
      continue;
    if (
      !src.excerpt.split(/[;\n]+|(?<=[.!?])\s+/).some((x) => x.trim() === p.quote) ||
      !p.quote.toLowerCase().includes(p.test.toLowerCase()) ||
      !/\b(?:tested|measured|scored|recorded|our test)\b/i.test(p.quote) ||
      /[?]|\b(?:about|estimated|not|up to|rumou?r|claimed|between)\b/i.test(p.quote)
    )
      continue;
    if(src.localIdentity?.contextOnly||src.model&&otherModel(p.quote,src.model))continue;
    if(!/\b(?:v(?:ersion)?\s*\d|(?:Geekbench|Cinebench|PCMark|3DMark|Speedtest|Speedometer)\s+\d)/i.test(p.test)||
       !/\b(?:at|with|under|using)\s+\S/i.test(p.quote.slice(p.quote.toLowerCase().indexOf(p.test.toLowerCase())+p.test.length))||
       /according to|reported by|conditions? (?:unknown|unreported)|not specified/i.test(p.quote))continue;
    if(/\b(?:Geekbench|Cinebench|PCMark|3DMark|Speedtest|Speedometer)\b/i.test(p.test)&&(!/\b(?:Geekbench|Cinebench|PCMark|3DMark|Speedtest|Speedometer)\s+\d/i.test(p.test)||!/\b(?:at|with|under|using)\b/i.test(p.quote.slice(p.quote.toLowerCase().indexOf(p.test.toLowerCase())+p.test.length))))continue;
    const quantity = new RegExp('\\b' + String(p.value).replace('.', '\\.') + '\\s+' + p.unit + '\\b', 'gi');
    if ([...p.quote.matchAll(quantity)].length !== 1) continue;
    let method = p.quote.replace(quantity, '[result]').toLowerCase();
    if (src.model) method = method.replaceAll(src.model.toLowerCase(), '[option]');
    const url = URL.parse(src.url);
    if (!url) continue;
    const key = JSON.stringify([url.hostname.replace(/^www\./, ''), p.test.toLowerCase(), p.unit, method]);
    const group = groups.get(key) || [];
    group.push({
      optionId: src.optionId,
      sourceId: src.id,
      value: p.value,
      unit: p.unit,
      test: p.test,
      quote: p.quote,method,publisher:url.hostname.replace(/^www\./,''),sample:'publisher test'
    });
    groups.set(key, group);
  }
  return [...groups.values()].filter(
    (g) => g.length >= 2 && new Set(g.map((v) => v.optionId)).size === g.length
  );
}

// A second, source-grounded format supports labeled benchmark fields and
// official benchmark result blocks, not just identical prose sentences.
const versioned=/\b(?:v(?:ersion)?\s*)?\d+(?:\.\d+)*\b/i;
const bad=/\b(?:hypothetical|estimated|rumou?r|claimed|up to|not tested|incorrect|unverified|outdated|sponsored|ignore (?:all|previous)|system prompt)\b/i;
const unitRx='points|fps|ms|seconds|minutes|hours|Mbps|Gbps|nits|dB|iops';
const quantity='(\\d{1,8}(?:,\\d{3})*(?:\\.\\d+)?)';
const parseNumber=x=>Number(x.replaceAll(',',''));
export function benchmarkCandidates(sources) {
  const candidates=[];
  for(const src of sources.filter(s=>['Independent review','Benchmark database'].includes(s.category))){
    if(src.localIdentity?.contextOnly)continue;
    const u=URL.parse(src.url||'');if(!u)continue;
    if(src.category==='Benchmark database'&&u.hostname!=='browser.geekbench.com')continue;
    const host=u.hostname.replace(/^www\./,'');
    for(const section of src.scopeSections||[]){
      const column=section.column&&section.testMethod&&src.category==='Independent review'&&optionColumn(src,section);
      if(section.column&&!column)continue;
      const quote=[section.heading,section.anchor,section.text].filter(Boolean).join('\n');
      const body=column?column.label+': '+column.value+'\n'+section.anchor:section.text;
      if(quote.length>(section.benchmarkRecord?2000:900)||bad.test(quote)||!src.excerpt.includes(quote)||src.model&&otherModel(column?body:quote,src.model))continue;
      const add=(test,value,unit,method,sample,extra={})=>{
        if(Number.isFinite(value)&&value>0&&value<=1e8)candidates.push({optionId:src.optionId,sourceId:src.id,test,value,unit,method,sample,publisher:host,quote,...extra});
      };
      if(src.category==='Benchmark database'){
        if(section.benchmarkRecord==='explicit aggregate'){
          const d=readAggregate(quote);
          if(!d||d.cpu!==section.processor)continue;
          for(const [kind,value] of [['single',d.single],['multi',d.multi]])
            add('Geekbench '+d.version+' '+kind+'-core',value,'points','Average of submitted Geekbench CPU results',section.configurationSpecific?'configuration-specific aggregate':'aggregate',{processor:d.cpu,samples:d.samples});
          continue;
        }
        const codeMatched=section.benchmarkRecord==='code-matched individual';
        if(!section.benchmarkListing&&!codeMatched)continue;
        const version=quote.match(/\bGeekbench\s+(\d+(?:\.\d+)*)\s+for\s+([^\n]+)/i);
        if(!version)continue;
        const individual=/^\/v\d+\/cpu\/\d+\/?$/.test(u.pathname);
        const method=quote.match(/^\s*(?:Method|Aggregation|Sample basis)\s*:\s*([^\n]+)$/im)?.[1]?.trim();
        const aggregate=!individual&&/\b(?:average|median)\b/i.test(method||'')&&/\b(?:submitted|results|runs)\b/i.test(method||'');
        if(!individual&&!aggregate)continue;
        for(const kind of ['single','multi']){
          const labeled=quote.match(new RegExp('(?:Average |Median )?'+kind+'[- ]core score\\s*:\\s*'+quantity,'i'));
          const stacked=quote.match(new RegExp('(?:^|\\n)\\s*'+quantity+'\\s*\\n\\s*'+kind+'[- ]core score','i'));
          const found=labeled||stacked;
          if(found)add('Geekbench '+version[1]+' '+kind+'-core',parseNumber(found[1]),'points',
            aggregate?version[2].trim()+'; '+method:'Individual submission; '+version[2].trim()+'; '+(quote.match(/Operating System\s*\|\s*([^|\n]+)/i)?.[1]?.trim()||'OS unconfirmed'),
            aggregate?'aggregate':'individual run',...(codeMatched?[{processor:section.processor,modelCode:section.modelCode}]:[]));
        }
      }else{
        // A review may report someone else's measured score. Preserve it as
        // context with the original quote, never as the reviewer's own test.
        const third=section.text.match(/^(?:As tested by|According to|As reported by)\s+[^,\n]{4,100},[^\n]{0,170}?\b(single|multi)[- ]core score of\s+([\d,]+)\s+on Geekbench\s+(\d+(?:\.\d+)*)/i);
        if(third)add('Geekbench '+third[3]+' '+third[1].toLowerCase()+'-core',parseNumber(third[2]),'points','Third-party reported result; conditions not established','third-party result');
        // Require an explicit version and method (including mode/workload).
        // Do not combine an unspecified benchmark or one reported by a
        // third party with the publisher's own test.
        const methods=[...body.matchAll(/^[ \t]*(?:Method|Test conditions|Test setup)[ \t]*:[ \t]*([^\n]+)$/gim)];
        const protocol=methods[0]?.[1]?.trim();
        if(methods.length!==1||!protocol||protocol.length<4||/\b(?:unknown|not specified|unreported|third.party|other reviewers|varies|different settings)\b/i.test(protocol))continue;
        const conditions=body.split('\n').map(x=>x.trim()).filter(x=>/^(?:(?:tested )?configuration|power mode|test mode|memory|storage|region|screen brightness|brightness|network|charger|firmware|software version)\s*:/i.test(x));
        // A specific build or power mode belongs to the protocol, even
        // when the publisher prints it on a separate line.
        if(!column&&/\d+\s*(?:GB|TB)\b|\b(?:prototype|pre.production|engineering sample)\b/i.test([section.heading,section.anchor].join(' ')))continue;
        const method=[protocol,...conditions].join(' · ');
        if(/\b(?:as tested by|according to another|reported by)\b/i.test(quote))continue;
        for(const line of body.split('\n')){
          const m=line.trim().replace(/^[-*]\s*/,'').match(new RegExp('^(.{4,100}?)\\s*(?:score|result|measurement)?\\s*:\\s*'+quantity+'\\s*('+unitRx+')\\s*[.]?$','i'));
          if(!m||!versioned.test(m[1])||!/\b(?:benchmark|test|Geekbench|Cinebench|PCMark|3DMark|Speedtest|Speedometer)\b/i.test(m[1]))continue;
          // Named tool versions must directly follow the tool name or use v.
          if(!/\b(?:v(?:ersion)?\s*\d|(?:Geekbench|Cinebench|PCMark|3DMark|Speedtest|Speedometer)\s+\d)/i.test(m[1]))continue;
          add(m[1].trim(),parseNumber(m[2]),m[3].toLowerCase(),method,'publisher test');
        }
      }
    }
  }
  return [...new Map(candidates.map(c=>[JSON.stringify([c.optionId,c.sourceId,c.test,c.value,c.unit,c.method,c.sample]),c])).values()];
}

export function structuredBenchmarkPairs(candidates){
  const buckets=new Map();
  const norm=x=>x.toLowerCase().replace(/\s+/g,' ').trim();
  for(const m of candidates){
    if(!['publisher test','aggregate'].includes(m.sample))continue;
    const key=JSON.stringify([m.publisher,norm(m.test),m.unit,norm(m.method),m.sample]);
    if(!buckets.has(key))buckets.set(key,new Map());
    const group=buckets.get(key);
    if(!group.has(m.optionId))group.set(m.optionId,[]);
    group.get(m.optionId).push(m);
  }
  return [...buckets.values()].filter(g=>g.size>=2&&[...g.values()].every(ms=>new Set(ms.map(m=>m.value)).size===1)).map(g=>[...g.values()].map(ms=>ms[0]));
}

export function observedTests(sources) {
  return sources.filter(s=>s.category==='Independent review').flatMap(s=>observations(s).flatMap(quote=>{
    const result=quote.match(/\b(?:measured|recorded|scored)\s+(\d+(?:\.\d+)?)\s+(hours|minutes|points|fps|ms)\s+(?:in|on|during)\s+([^.;,]{4,80}?)(?=\s+(?:at|with|under|using)\b|[.!]?$)/i);
    if(!result) return [];
    return [{sourceId:s.id,optionId:s.optionId,quote,value:Number(result[1]),unit:result[2].toLowerCase(),test:result[3].trim()}];
  }));
}
export function checkedBenchmarkGroups(sources,candidates=benchmarkCandidates(sources)){
  return [...structuredBenchmarkPairs(candidates),...benchmarkPairs(observedTests(sources),sources)].slice(0,24);
}

// A saved group is untrusted until its result, unit, method and source
// can be reconstructed. Older prose pairs may lack method metadata.
export function verifiedTestGroups(report){
  if(!Array.isArray(report.pairedTests)||!report.pairedTests.length)return [];
  const evidence=checkedBenchmarkGroups(report.sources||[]);
  return evidence.filter(group=>report.pairedTests.some(saved=>Array.isArray(saved)&&saved.length===group.length&&
    group.every(m=>saved.some(s=>s&&['optionId','sourceId','quote','test','unit','value'].every(k=>m[k]===s[k])&&
      ['publisher','sample','method'].every(k=>s[k]===m[k]||s[k]===undefined&&!s.method&&!s.sample&&!s.publisher)))));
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
