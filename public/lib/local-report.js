import {purchaseConditions,purchaseProfiles,researchInterests,focusFor,purchaseTarget} from './research-plan.js';
import { otherModel, matchesOption, confirmedDate, mixedCatalog } from './identity.js';
import { publicURL } from './domain.js';
import {
  evaluate
} from './evidence.js';
import {
  highStakes
} from './domain.js';
export function recheckLegacy(report) {
  if (report.mode!=='live') return report;
  if (Array.isArray(report.facts)) {
    if (!report.sources.some(mixedCatalog)) return report;
    // Recheck older stored rows against the same evidence at the original
    // date. Never rewrite the saved record or fetch replacement sources.
    return {...report,rows:evaluate(report.options,report.profile,report.sources,report.date,report.facts,
      {...report.insightInterests,localBudget:report.decisionLimits?.budget??null})};
  }
  const sources=report.sources.flatMap(src=>{
    if (!src.url || src.category==='User document') return [src];
    const option=report.options.find(o=>o.id===src.optionId);
    if (!option || !publicURL(src.url) || !matchesOption(src.title,option.name) ||
      otherModel(new URL(src.url).pathname,option.name) || otherModel(src.excerpt,option.name)) return [];
    return [{...src,model:option.name,published:confirmedDate(src.published,src.title,src.category,src.excerpt,report.date)}];
  });
  return {...report,sources,rows:evaluate(report.options,report.profile,sources,report.date),
    highlights:(report.highlights||[]).filter(id=>sources.some(s=>s.id===id))};
}
import {marketSources} from './market.js';
import {replayFindings} from './observations.js';
export function splitGoals(context='',requirements=''){
  const soft=[],strict=[];
  for(const line of requirements.split(/[;\n]+/).map(v=>v.trim()).filter(Boolean)){
    if(/^(?:(?:i )?(?:prefer|prioritize|value) )?(?:best |good )?(?:price[ \/-]*(?:to[ -]*)?performance(?: ratio)?|value for money|everyday use|daily use|best value|bang for (?:my |the )?buck)[.!]?$/i.test(line))soft.push(line);
    else strict.push(line);
  }
  return {context:[context.trim(),...soft].filter(Boolean).join('; '),requirements:strict.join('; ')};
}
export function attachDetails(report, draft) {
  const sources = marketSources(report.sources,report.profile);
  for (const [i, o] of report.options.entries()) {
    const d = draft.options[i];
    if (d?.notes?.trim()) sources.push({
      id: 'u' + (i + 1),
      optionId: o.id,
      category: 'User document',
      title: d.filename || o.name + ' · reviewed notes',
      url: '',
      providedURL: d.url || '',
      excerpt: d.notes.trim().slice(0, 2400),
      retrieved: report.date,
      published: d.published || null
    });
  }
  const {context,requirements}=splitGoals(draft.context,draft.requirements);
  const interests={...report.insightInterests,...researchInterests([context,requirements].join(' '),draft.budget||'')};
  if(draft.weights?.performance>=4)interests.review=true;
  if(report.profile==='laptop'&&['batteryTest','web','video'].some(k=>draft.weights?.[k]>=4)){interests.battery=true;interests.review=true;}
  if(['price','rent','monthly','total'].some(k=>draft.weights?.[k]>=4))interests.price=true;
  if(purchaseProfiles.has(report.profile)){
    interests.purchaseTarget=purchaseTarget(draft.purchaseTarget||report.insightInterests?.purchaseTarget,report.profile);
    interests.purchaseCondition=purchaseConditions.includes(draft.purchaseCondition)?draft.purchaseCondition:(report.insightInterests?.purchaseCondition||'any');
    if(interests.purchaseCondition!=='any')interests.price=true;
  }
  interests.performanceFocus=focusFor(report.profile,interests.performanceFocus);
  return {
    ...report,
    sources,
    findings:replayFindings(sources),
    insightInterests:interests,
    rows: evaluate(report.options, report.profile, sources, report.date, report.facts, {...interests,localBudget:draft.budget!==''&&draft.budget!=null&&Number.isFinite(Number(draft.budget))?Number(draft.budget):null}),
    context,
    requirements,
    decisionLimits:{budget:draft.budget!==''&&Number.isFinite(Number(draft.budget))&&draft.budget!=null?Number(draft.budget):null,
      limits:{...draft.limits,...Object.fromEntries(Object.entries(purchaseTarget(draft.purchaseTarget,report.profile)).map(([k,value])=>[k,{operator:'min',value}]))}},
    highStakes: Boolean(draft.sensitive) || report.highStakes || highStakes([context, requirements, ...sources.filter(s => s
      .category === 'User document').map(s => s.excerpt)].join(' '))
  };
}
export function localReport(options, profile, draft) {
  const base = {
    id: crypto.randomUUID(),
    version: 1,
    mode: 'documents',
    date: new Date().toISOString(),
    profile,
    options,
    title: options.map(o => o.name).join(' vs '),
    sources: [],
    warnings: ['This report uses only the details you reviewed. Website links have not been researched.'],
    highlights: [],
    highStakes: highStakes(options.map(o => o.name).join(' '))
  };
  return attachDetails(base, draft);
}
export async function readStream(response, progress) {
  if (!response.ok) {
    const error = Error('Research could not start.');
    try {
      const data = await response.json();
      error.message = data.error || error.message;
      error.allowance = data.allowance;
    } catch {}
    throw error;
  }
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let buffer = '',
    report;
  while (true) {
    const {
      value,
      done
    } = await reader.read();
    buffer += decoder.decode(value, {
      stream: !done
    });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines.filter(Boolean)) {
      const ev = JSON.parse(line);
      if (ev.kind === 'progress') progress(ev);
      if (ev.kind === 'error') throw Object.assign(Error(ev.message), { allowance: ev.allowance });
      if (ev.kind === 'report') report = ev.report;
    }
    if (done) break;
  }
  if (!report) throw Error('The connection ended before the report was ready.');
  return report;
}
