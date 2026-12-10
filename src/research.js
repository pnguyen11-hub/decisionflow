import { analyze } from './analysis.js';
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
  search,
  ai, cache, interests={}, retainedSources, saveEvidence, recordCachedStage, plan = searchPlan(options, profile),
  emit = () => {},
  now = new Date().toISOString()
}) {
  const sources = retainedSources ? structuredClone(retainedSources) : [],
    warnings = [];
  for (const o of options.filter(o => ambiguous(o.name))) warnings.push('Add the display size and chip for ' + o.name +
    ' to match the exact model.');
  emit({
    stage: 'Identified options',
    done: 0,
    total: plan.length
  });
  for (const [i, job] of plan.entries()) {
    if (alreadyCovered(job,sources,profile)) continue;
    try {
      const hit = await search(job);
      collect(Array.isArray(hit) ? hit : hit.results, job.option, hit.retrieved || now, sources, options);
    } catch (e) {
      if (!sources.length || e.preflight) throw e;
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
  checkSourceDates(sources);
  if (!retainedSources && sources.length && saveEvidence) await saveEvidence(sources);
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
