import { otherModel, matchesOption, confirmedDate } from './identity.js';
import { publicURL } from './domain.js';
import {
  evaluate
} from './evidence.js';
import {
  highStakes
} from './domain.js';
export function recheckLegacy(report) {
  if (report.mode!=='live' || Array.isArray(report.facts)) return report;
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
export function attachDetails(report, draft) {
  const sources = [...report.sources];
  for (const [i, o] of report.options.entries()) {
    const d = draft.options[i];
    if (d?.notes?.trim()) sources.push({
      id: 'u' + (i + 1),
      optionId: o.id,
      category: 'User document',
      title: d.filename || o.name + ' · reviewed notes',
      url: '',
      excerpt: d.notes.trim().slice(0, 2400),
      retrieved: report.date,
      published: d.published || null
    });
  }
  const context = draft.context?.trim() || '',
    requirements = draft.requirements?.trim() || '';
  return {
    ...report,
    sources,
    rows: evaluate(report.options, report.profile, sources, report.date, report.facts),
    context,
    requirements,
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
