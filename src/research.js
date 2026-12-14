import {marketSources} from '../public/lib/market.js';
import {researchChoices,nextResearch} from './allocation.js';
import { analyze } from './analysis.js';
import { selectExtractTargets,reuseExtracts,applyExtractResult } from './extraction.js';
import {
  profileFor,
  highStakes,
  ambiguous
} from '../public/lib/domain.js';
import {
  evaluate
} from '../public/lib/evidence.js';
import {
  collectResults, alreadyCovered, checkSourceDates,
  searchPlan
} from './sources.js';
import {
  ResearchError
} from './providers.js';
export async function research({
  options,
  profile = profileFor(options.map(o => o.name)),
  search, extract, remainingTavily,allocation,rememberAllocation,
  ai, cache, interests={}, retainedSources, retainedHits=[], saveEvidence, recordCachedStage, plan = searchPlan(options, profile, interests),
  emit = () => {},
  now = new Date().toISOString()
}) {
  const sources = retainedSources ? marketSources(structuredClone(retainedSources),profile) : [],
    warnings = [],sourceDiagnostics=[];
  const hits=[...retainedHits],lookedUp=new Map(),appliedExtracts=new Set(),loadedExtracts=new Set();
  const choices=allocation===undefined?researchChoices(options,profile,interests,plan):null;
  const adaptive=!!(allocation||choices);
  const queue=[...(choices||plan)];
  const limit=Math.min(8,allocation?.ceiling??plan.length);
  const attempted=[];
  let spent=0;
  const remaining=()=>Math.max(0,Math.min(remainingTavily?.()??limit,limit-spent));
  const attemptedQueries=new Set();
  let attemptedExtract=false,stopped=false,timedOut=null;
  async function selectiveExtract(priorityOnly=false,selected){
    if(!extract||attemptedExtract||stopped||remaining()<1||!hits.length)return false;
    const targets=selected||selectExtractTargets({options,profile,interests,sources,hits,now,excluded:loadedExtracts});
    if(!targets.length||priorityOnly&&!targets.some(t=>t.prioritized))return false;
    attemptedExtract=true;
    spent++;
    // The original search evidence is safely checkpointed before another
    // provider call is allowed to add content to the same sources.
    if(saveEvidence&&sources.length)await saveEvidence(sources);
    emit({stage:'Retrieving missing information from selected sources',
      sources:new Set(targets.map(t=>t.url)).size});
    try{
      const response=await extract(targets);
      const added=await applyExtractResult({response,targets,options,sources,cache,now:new Date().toISOString(),diagnostics:sourceDiagnostics});
      const requested=new Set(targets.map(t=>t.url)).size;
      if(added<requested)warnings.push('Some selected pages could not be retrieved or did not contain usable option-specific evidence. Existing evidence is retained; no automatic retry.');
      if(saveEvidence&&sources.length)await saveEvidence(sources);
      emit({stage:'Checked additional source content',sources:sources.length});
    }catch(e){
      if(e.preflight)throw e;
      stopped=true;
      warnings.push((e.status===429?'Selective extraction stopped at the research allowance.':'Selective extraction was unavailable.')+' Existing evidence is retained; no automatic retry.');
    }
    // A reserved slot is used even if its final provider charge is zero.
    return true;
  }
  for (const o of options.filter(o => ambiguous(o.name))) warnings.push('Add the display size and chip for ' + o.name +
    ' to match the exact model.');
  emit({
    stage: 'Identified options',
    done: 0,
    total: limit
  });
  if(retainedSources?.length){
    // A saved raw search response can enrich an old filtered checkpoint
    // with the new offer/benchmark scope without recontacting a provider.
    for(const hit of retainedHits)if(hit.option&&hit.retrieved)
      collectResults(hit.results||[],hit.option,hit.retrieved,sources,options,{recheck:true,profile,diagnostics:sourceDiagnostics});
    hits.push({results:retainedSources.map(s=>({url:s.url,title:s.title})),retrieved:now});
    await reuseExtracts({hits,options,sources,profile,interests,cache,seen:lookedUp,applied:appliedExtracts,loaded:loadedExtracts,emit:recordCachedStage,diagnostics:sourceDiagnostics});
  }
  while(queue.length) {
    let planned;
    if(adaptive&&queue[0].stage!=='cached evidence'){
      if(!remaining())break;
      const rows=evaluate(options,profile,sources,now,[],interests);
      const targets=extract&&!attemptedExtract&&hits.length?selectExtractTargets({
        options,profile,interests,sources,hits,now,excluded:loadedExtracts,rows}):[];
      const next=nextResearch({jobs:queue,options,profile,interests,sources,rows,targets,attempted});
      if(!next)break;
      if(next.targets){
        await selectiveExtract(false,next.targets);
        if(stopped)break;
        continue;
      }
      [planned]=queue.splice(queue.indexOf(next.job),1);
    }else planned=queue.shift();
    let job=planned;
    if(planned.alternative||planned.conditional){
      const rows=evaluate(options,profile,sources,now,[],interests);
      const hasSpecs=Object.entries(rows).some(([k,row])=>k!=='price'&&Number.isFinite(row[planned.option.id]?.value));
      if(hasSpecs&&planned.conditional)continue;
      if(!hasSpecs&&planned.alternative)job=planned.alternative;
    }
    if (!adaptive&&alreadyCovered(job,sources,profile,options,interests)) continue;
    // Try one reliable extract before broad follow-up searches. For a
    // fully targeted plan, preserve both options’ review and owner slots
    // only for a priority gap; pricing and the first targeted query remain.
    if(!adaptive&&extract&&job.stage!=='cached evidence'&&
      (job.stage==='missing evidence'||job.stage==='price followup')){
      const ran=await selectiveExtract(job.stage!=='missing evidence');
      if(ran&&stopped)break;
      if(ran&&alreadyCovered(job,sources,profile,options,interests))continue;
    }
    const cached=['cached evidence','offline replay'].includes(job.stage);
    if(!cached&&remaining()<1)break;
    const signature=job.query.toLowerCase();
    if(attemptedQueries.has(signature))continue;
    attemptedQueries.add(signature);
    attempted.push(cached?{...job,stage:job.originalStage}:job);
    if(!cached)spent++;
    try {
      const hit = await search(job);
      const results=Array.isArray(hit)?hit:hit.results,retrieved=hit.retrieved||now;
      collectResults(results,job.option,retrieved,sources,options,{profile,diagnostics:sourceDiagnostics});
      hits.push({option:job.option,results,retrieved});

      await reuseExtracts({hits,options,sources,profile,interests,cache,seen:lookedUp,applied:appliedExtracts,loaded:loadedExtracts,emit:recordCachedStage,diagnostics:sourceDiagnostics});
    } catch (e) {
      // A timeout does not prove the provider failed to charge. The
      // already-dispatched slot remains spent; only distinct pre-approved
      // jobs may continue. Explicit limits/preflight/overrun still stop.
      if(e.searchTimeout&&!e.preflight&&!e.stopTavily&&e.status!==429){
        timedOut=e;
        warnings.push('A search for '+job.option.name+' ('+(job.stage||'search')+') timed out. One credit is held conservatively; this query will not be retried. Results are partial.');
        emit({stage:'Search timed out · no retry',done:spent,total:limit});
        continue;
      }
      if (!sources.length || e.preflight) throw e;
      stopped=true;
      if (e.status === 429) {
        warnings.push((e instanceof ResearchError ? e.message : 'A research limit was reached.') + ' Previously retrieved evidence is shown.');
        break;
      }
      warnings.push('A search for ' + job.option.name + ' was unavailable. Results are partial.');
      break;
    }
    emit({
      stage: 'Collected search results',
      done: spent,
      total: limit
    });
  }
  if(timedOut&&!sources.length)throw timedOut;
  // Any slots saved by complete or cached search results can be used here,
  // still within exactly the same maximum credit estimate.
  await selectiveExtract();
  checkSourceDates(sources);
  if ((!retainedSources||loadedExtracts.size) && sources.length && saveEvidence) await saveEvidence(sources);
  if(!stopped&&!timedOut&&adaptive)await rememberAllocation?.();
  emit({
    stage: 'Checked sources and option versions',
    sources: sources.length
  });
  const analysis = await analyze(sources,options,profile,ai,cache,warnings,{interests,now,emit:recordCachedStage});
  const rows = analysis.rows || evaluate(options, profile, sources, now, analysis.facts, interests);
  emit({
    stage: 'Checked measurements and conflicts'
  });
  emit({
    stage: 'Prepared report from checked evidence'
  });
  return {
    version: 1,
    id: crypto.randomUUID(),
    mode: 'live',
    date: now,
    profile,
    options,
    sources,
    rows,
    warnings,
    sourceDiagnostics,
    ...analysis,
    title: options.map(o => o.name).join(' vs '),
    highStakes: highStakes(options.map(o => o.name).join(' '))
  };
}
