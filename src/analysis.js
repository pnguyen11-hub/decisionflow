import { replayFindings, observations } from '../public/lib/observations.js';
import { benchmarkPairs } from './benchmarks.js';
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
// Pair only named, measured tests that retain the same recorded method. The
// existing pair validator checks the full original statement again.
function observedTests(sources) {
  return sources.filter(s=>s.category==='Independent review').flatMap(s=>observations(s).flatMap(quote=>{
    const result=quote.match(/\b(?:measured|recorded|scored)\s+(\d+(?:\.\d+)?)\s+(hours|minutes|points|fps|ms)\s+(?:in|on|during)\s+([^.;,]{4,80}?)(?=\s+(?:at|with|under|using)\b|[.!]?$)/i);
    if(!result) return [];
    return [{sourceId:s.id,optionId:s.optionId,quote,value:Number(result[1]),unit:result[2].toLowerCase(),test:result[3].trim()}];
  }));
}
export async function analyze(sources,options,profile,ai,cache,warnings,settings={}) {
  const analysis=await stagedAnalysis(sources,options,profile,ai,cache,warnings,settings);
  return {...analysis,findings:replayFindings(sources),pairedTests:benchmarkPairs(observedTests(sources),sources)};
}
