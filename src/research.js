import {
  profileFor,
  highStakes,
  ambiguous
} from '../public/lib/domain.js';
import {
  evaluate
} from '../public/lib/evidence.js';
import {
  collect,
  searchPlan
} from './sources.js';
import {
  selectHighlights, ResearchError
} from './providers.js';
export async function research({
  options,
  profile = profileFor(options.map(o => o.name)),
  search,
  ai,
  emit = () => {},
  now = new Date().toISOString()
}) {
  const plan = searchPlan(options, profile),
    sources = [],
    warnings = [];
  for (const o of options.filter(o => ambiguous(o.name))) warnings.push('Add the display size and chip for ' + o.name +
    ' to match the exact model.');
  emit({
    stage: 'Identified options',
    done: 0,
    total: plan.length
  });
  for (const [i, job] of plan.entries()) {
    try {
      collect(await search(job), job.option, now, sources);
    } catch (e) {
      if (!sources.length) throw e;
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
  emit({
    stage: 'Checked sources and option versions',
    sources: sources.length
  });
  const rows = evaluate(options, profile, sources, now);
  emit({
    stage: 'Checked measurements and conflicts'
  });
  const highlights = await selectHighlights(sources, ai, warnings);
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
    highlights,
    title: options.map(o => o.name).join(' vs '),
    highStakes: highStakes(options.map(o => o.name).join(' '))
  };
}
