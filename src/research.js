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
  collect, alreadyCovered, checkSourceDates,
  searchPlan
} from './sources.js';
import {
  ResearchError
} from './providers.js';
export async function research({
  options,
  profile = profileFor(options.map(o => o.name)),
  search, extract, remainingTavily=()=>0,
  ai, cache, interests={}, retainedSources, retainedHits=[], saveEvidence, recordCachedStage, plan = searchPlan(options, profile),
  emit = () => {},
  now = new Date().toISOString()
}) {
  const sources = retainedSources ? structuredClone(retainedSources) : [],
    warnings = [];
  const hits=[...retainedHits],lookedUp=new Map(),appliedExtracts=new Set(),loadedExtracts=new Set(),completedStages=new Set();
  let attemptedExtract=false,stopped=false;
  async function selectiveExtract(priorityOnly=false){
    if(!extract||attemptedExtract||stopped||remainingTavily()<1||!hits.length)return false;
    const targets=selectExtractTargets({options,profile,interests,sources,hits,now,excluded:loadedExtracts});
    if(!targets.length||priorityOnly&&!targets.some(t=>t.prioritized))return false;
    attemptedExtract=true;
    // The original search evidence is safely checkpointed before another
    // provider call is allowed to add content to the same sources.
    if(saveEvidence&&sources.length)await saveEvidence(sources);
    emit({stage:'Retrieving missing information from selected sources',
      sources:new Set(targets.map(t=>t.url)).size});
    try{
      const response=await extract(targets);
      const added=await applyExtractResult({response,targets,options,sources,cache,now:new Date().toISOString()});
      const requested=new Set(targets.map(t=>t.url)).size;
      if(added<requested)warnings.push('Some selected pages could not be extracted. Existing evidence is retained; no automatic retry.');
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
    total: plan.length
  });
  if(retainedSources?.length){
    hits.push({results:retainedSources.map(s=>({url:s.url,title:s.title})),retrieved:now});
    await reuseExtracts({hits,options,sources,cache,seen:lookedUp,applied:appliedExtracts,loaded:loadedExtracts,emit:recordCachedStage});
  }
  for (const [i, job] of plan.entries()) {
    if (alreadyCovered(job,sources,profile)) continue;
    // Try one reliable extract before broad follow-up searches. For a
    // fully targeted plan, a final repeat review/owner lookup may be replaced
    // only for a priority gap; pricing and the first targeted query remain.
    if(extract&&job.stage!=='cached evidence'&&
      (job.stage==='missing evidence'||remainingTavily()===1&&['review','owner'].includes(job.stage)&&completedStages.has(job.stage))){
      const ran=await selectiveExtract(job.stage!=='missing evidence');
      if(ran&&stopped)break;
      if(ran&&alreadyCovered(job,sources,profile))continue;
    }
    if(extract&&job.stage!=='cached evidence'&&remainingTavily()<1)break;
    try {
      const hit = await search(job);
      const results=Array.isArray(hit)?hit:hit.results,retrieved=hit.retrieved||now;
      collect(results,job.option,retrieved,sources,options);
      hits.push({option:job.option,results,retrieved});
      completedStages.add(job.originalStage||job.stage);
      await reuseExtracts({hits,options,sources,cache,seen:lookedUp,applied:appliedExtracts,loaded:loadedExtracts,emit:recordCachedStage});
    } catch (e) {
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
      done: i + 1,
      total: plan.length
    });
  }
  // Any slots saved by complete or cached search results can be used here,
  // still within exactly the same maximum credit estimate.
  await selectiveExtract();
  checkSourceDates(sources);
  if ((!retainedSources||loadedExtracts.size) && sources.length && saveEvidence) await saveEvidence(sources);
  emit({
    stage: 'Checked sources and option versions',
    sources: sources.length
  });
  const analysis = await analyze(sources,options,profile,ai,cache,warnings,{interests,now,emit:recordCachedStage});
  const rows = analysis.rows || evaluate(options, profile, sources, now, analysis.facts);
  emit({
    stage: 'Checked measurements and conflicts'
  });
  emit({
    stage: 'Prepared report'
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
    ...analysis,
    title: options.map(o => o.name).join(' vs '),
    highStakes: highStakes(options.map(o => o.name).join(' '))
  };
}
