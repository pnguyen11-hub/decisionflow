import {decisionEvidence} from './decision-evidence.js';
import {reviewComparisons} from './review-context.js';
import {mentionsOption} from './identity.js';
import {highStakes} from './domain.js';
import {mixedDecision} from './criteria.js';

// Guidance only. Rebuild from scoped readings on every edit. This module
// cannot create a claim, a personal rating, a cost input or a test score.
export function decisionContext(r,s,readings=decisionEvidence(r,s)){
  if(r.mode!=='live'||r.highStakes||r.options.length!==2||highStakes(r.options.map(o=>o.name).join(' '))||
    mixedDecision(r).crossType||mixedDecision(r).differentTravel)return {};
  const reviews=reviewComparisons(r);
  const active=topic=>readings.find(f=>f.topic===topic&&f.status!=='Conflicting results');
  const valid=m=>r.sources.some(src=>src.id===m.sourceId&&src.optionId===m.optionId&&
    src.model===r.options.find(o=>o.id===m.optionId)?.name&&!src.localIdentity?.contextOnly&&src.excerpt?.includes(m.quote));
  const records=topic=>(active(topic)?.records||[]).filter(valid);
  const official=(topic,accept)=>records(topic).filter(m=>m.kind==='Manufacturer rating'&&Number.isFinite(m.value)&&accept(m));
  const pair=rows=>{
    const ordered=r.options.map(o=>rows.filter(m=>m.optionId===o.id));
    if(ordered.some(group=>group.length!==1))return;
    const [a,b]=ordered.flat();
    if(a.unit!==b.unit)return;
    return {values:[a.value,b.value],unit:a.unit,refs:[a.sourceId,b.sourceId]};
  };
  const summary=m=>({values:m.values,unit:m.unit,refs:m.refs});
  const context={};
  const motion=active('smoothness');
  const rates=reviews.filter(m=>m.topic==='smoothness');
  const hz=official('smoothness',m=>m.unit==='Hz');
  if(motion&&!motion.comparable.length&&rates.length&&rates.every(m=>m.values.every((v,i)=>v===rates[0].values[i]))&&
    hz.every(m=>m.value===rates[0].values[r.options.findIndex(o=>o.id===m.optionId)])){
    const rate=rates[0];
    context.motion={...summary(rate),refs:[...rate.refs,...hz.map(m=>m.sourceId)],
      ceilings:r.options.map(o=>hz.some(m=>m.optionId===o.id&&m.label==='Adaptive refresh ceiling'))};
  }
  const peak=pair(official(active('sunlight')?'sunlight':'smoothness',m=>m.label==='Outdoor brightness'&&m.basis==='peak outdoors'));
  if(peak)context.outdoorPeak=peak;
  for(const [key,label] of [['front','Front camera'],['ultrawide','Ultra Wide']]){
    const pixels=pair(official('camera',m=>m.label?.toLowerCase()===label.toLowerCase()&&m.unit==='MP'));
    if(pixels)context[key]=pixels;
  }
  // An observation needs an explicit subject, its verbatim source span and
  // a narrow positive description. No general quality rating or vote.
  for(const [key,topic,pattern] of [
    ['scrollObservation','smoothness',/\bscrolling (?:on|through|with) .{1,80} is (?:noticeably )?smoother\b/i],
    ['cameraObservation','camera',/\bsmoother (?:image )?stabili[sz]ation (?:with |in )?video and stronger low[ -]light performance\b/i]
  ]){
    const supported=records(topic).filter(m=>m.kind==='Review observation'&&pattern.test(m.quote)&&
      !/\b(?:not|never|without|hardly|no|less|would|could|if|might|but|unlike|isn['’]t)\b/i.test(m.quote)&&
      r.options.every(o=>mentionsOption(m.quote,o.name)===(o.id===m.optionId))&&
      reviews.some(x=>x.refs.includes(m.sourceId)));
    if(supported.length===1)context[key]={subject:supported[0].optionId,refs:[supported[0].sourceId]};
  }
  const runtime=active('endurance');
  if(runtime&&!runtime.comparable.length){
    const tests=reviews.filter(m=>m.topic==='endurance').map(m=>({...summary(m),
      protocol:/\bstreaming\b.*\bfull brightness\b/i.test(m.method||'')?'full_brightness_stream':'drain_test'}));
    if(tests.length)context.runtime=tests;
  }
  const wired=official('charging',m=>m.methodType==='wired');
  const charge=pair(wired);
  if(charge&&wired[0].target===wired[1].target&&!active('charging').comparable.length)
    context.wired={...charge,target:wired[0].target,watts:r.options.map(o=>wired.find(m=>m.optionId===o.id).watts)};

  if(!s||s.weights?.performance>0||active('export')){
    for(const topic of ['cpu','graphics','export']){
      const rows=reviews.filter(m=>m.topic===topic);
      if(rows.length&&!readings.some(f=>f.topic===topic&&(f.comparable.length||f.status==='Conflicting results')))
        context[topic]=rows.map(summary);
    }
  }
  return context;
}

// A conditional shortlist requires aligned evidence across priorities.
// Share these checks between the request builder and the visible brief.
export function alignedEvidence(facts,c){
  const storage=facts.find(f=>f.id==='capacity'&&f.favors);
  const ratings=facts.filter(f=>['playback','streamed'].includes(f.id));
  if(!storage||!ratings.length||!ratings.every(f=>f.favors===storage.favors))return;
  const i=storage.values.findIndex(v=>v.optionId===storage.favors),j=1-i;
  const higher=m=>m&&m.values[i]>m.values[j];
  if(i<0||!higher(c.motion)||!c.runtime?.length||!c.runtime.every(higher))return;
  return {storage,brighter:higher(c.outdoorPeak),camera:higher(c.front)&&higher(c.ultrawide),
    charging:c.wired&&c.wired.values[i]<c.wired.values[j]&&c.wired.watts[i]>c.wired.watts[j]};
}

export function benchmarkLead(c){
  if(!c.cpu||!c.graphics||!c.export)return;
  const tests=[...c.cpu,...c.graphics],timed=c.export[0];
  const i=tests[0].values[0]>tests[0].values[1]?0:1;
  if(tests.every(t=>t.values[i]>t.values[1-i])&&c.export.length===1&&
    timed.values[0]===timed.values[1]&&tests.every(t=>t.refs.every(id=>timed.refs.includes(id))))return i;
}

// Each focus names a whole practical question. Only the fixed labels and
// numbers are eligible for the model. The proof retains local source IDs.
export function contextFrames(c,aligned){
  const frames={};
  const use=(key,fields,eligible)=>{
    if((!aligned||eligible)&&fields.every(k=>c[k]))frames[key]=Object.fromEntries(fields.map(k=>[k,c[k]]));
  };
  use('motion_in_daylight',['motion','outdoorPeak',...(c.scrollObservation?['scrollObservation']:[])],aligned?.brighter);
  use('group_photos_and_video',['front','ultrawide',...(c.cameraObservation?['cameraObservation']:[])],aligned?.camera);
  use('runtime_or_short_charge',['runtime','wired'],aligned?.charging);
  use('benchmark_or_actual_task',['cpu','graphics','export'],benchmarkLead(c)!==undefined);
  return frames;
}
