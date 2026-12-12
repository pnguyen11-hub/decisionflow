import { replayFindings } from '../public/lib/observations.js';
import { benchmarkPairs, benchmarkCandidates, checkedBenchmarkGroups } from './benchmarks.js';
import { validateClaim } from '../public/lib/evidence.js';
import { stagedAnalysis } from './staged-analysis.js';
export { model, checkAnalysis } from './staged-analysis.js';

export function validateAnalysis(data, sources, keys) {
  const facts = [];
  for (const f of (Array.isArray(data?.facts) ? data.facts : []).slice(0, 100)) {
    if (!f || !keys.includes(f.key)) continue;
    const fact = {
      sourceId: f.sourceId,
      optionId: f.optionId,
      key: f.key,
      value: f.value,
      quote: f.quote,
      extracted: true
    };
    if (validateClaim(fact, sources)) facts.push(fact);
  }
  const findings = replayFindings(sources, Array.isArray(data?.findings) ? data.findings.slice(0,24) : []);
  const highlights = [
    ...new Set(
      (Array.isArray(data?.highlights) ? data.highlights : []).filter((id) =>
        sources.some((s) => s.id === id)
      )
    )
  ].slice(0, 3);
  const pairedTests = benchmarkPairs(data?.tests, sources);
  return { facts, findings, highlights, pairedTests };
}
export async function analyze(sources,options,profile,ai,cache,warnings,settings={}) {
  const benchmarkObservations=benchmarkCandidates(sources);
  const pairedTests=checkedBenchmarkGroups(sources,benchmarkObservations);
  const analysis=await stagedAnalysis(sources,options,profile,ai,cache,warnings,{...settings,pairedTests});
  return {...analysis,findings:replayFindings(sources),pairedTests,benchmarkObservations};
}
