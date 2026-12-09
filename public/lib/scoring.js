import { initialWeights, valuePriority } from './preferences.js';
import {
  metrics
} from './domain.js';
const ids = r => r.options.map(o => o.id);
const finite = v => typeof v === 'number' && Number.isFinite(v);
export function priceKey(profile) {
  return ({
    housing: 'rent',
    service: 'monthly',
    transport: 'monthly'
  })[profile] || 'price';
}
export function defaultSettings(report) {
  return {
    weights: initialWeights(report,priceKey(report.profile)),
    budget: null,
    ratings: {},
    checks: {},
    months: 12,
    adjustments: {}, assumedPrices: {},
    extraMonthly: {},
    extraUpfront: {},
    comparable: {}
  };
}
export function valueFor(r, s, key, id) {
  if (key === 'total') return s.compareTotals ? costEstimate(r, s, id)?.total ?? null : null;
  if (key === 'personal') {
    const rating = s.ratings?.[id];
    return rating && r.sources.some(src => src.id === rating.sourceId && src.optionId === id) &&
      Number.isInteger(rating.value) && rating.value >= 1 && rating.value <= 5 ? rating.value : null;
  }
  const assumed = s.assumedPrices?.[id];
  const value = key===priceKey(r.profile) && finite(assumed) && assumed>=0 ? assumed : r.rows[key]?.[id]?.value;
  if (!finite(value)) return null;
  return key === priceKey(r.profile) ? Math.max(0, value + (s.adjustments[id] || 0)) : value;
}
export function score(r, s) {
  const optionIds = ids(r),
    active = [...Object.keys(r.rows), 'personal', 'total'].filter(k => s.weights[k] > 0 && metrics[k].direction);
  const comparable = active.filter(k => optionIds.every(id => finite(valueFor(r, s, k, id))) &&
    (!['commute', 'trip', 'time', 'price', 'ssd'].includes(k) && !(k===priceKey(r.profile) && Object.values(s.assumedPrices||{}).some(finite)) || s.comparable[k] || r.mode === 'demo'));
  const total = comparable.reduce((a, k) => a + s.weights[k], 0);
  const ranked = r.options.map(o => {
    const cost = valueFor(r, s, priceKey(r.profile), o.id);
    let state = 'Eligible';
    if (finite(s.budget) && (cost === null || cost > s.budget)) state = cost === null ? 'Budget unknown' :
    'Over budget';
    if (r.requirements?.trim() && s.checks[o.id] !== true) state = s.checks[o.id] === false ? 'Requirement unmet' :
      'Requirement unchecked';
    const parts = comparable.map(k => {
      const vals = optionIds.map(id => valueFor(r, s, k, id)),
        v = valueFor(r, s, k, o.id);
      const best = metrics[k].direction === 1 ? Math.max(...vals) : Math.min(...vals);
      // Symmetric relative gap avoids turning tiny differences into 0 vs 100.
      const fit = v === best ? 1 : 1 - Math.abs(best - v) / Math.max(...vals, 1);
      return {
        key: k,
        fit: 100 * fit,
        weight: s.weights[k]
      };
    });
    return {
      id: o.id,
      name: o.name,
      score: total ? parts.reduce((a, p) => a + p.fit * p.weight, 0) / total : null,
      state,
      parts
    };
  }).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const eligible = ranked.filter(o => o.state === 'Eligible'),
    coverage = active.length ? total / active.reduce((a, k) => a + s.weights[k], 0) : 0;
  let title = 'More evidence needed',
    reason = 'There are too few shared measurements for a fair ranking.';
  if (r.highStakes) {
    title = 'Review with a qualified professional';
    reason = 'Use these sources to prepare questions. A personal recommendation is withheld for this decision.';
  } else if (ranked.some(o => ['Requirement unchecked', 'Budget unknown'].includes(o.state))) {
    title = 'Check your requirements';
    reason = 'A budget or deal-breaker still needs confirmation.';
  } else if (!eligible.length) {
    title = 'No option meets your limits';
    reason = 'Review your budget and deal-breakers below.';
  } else if (valuePriority(r.context) && !comparable.includes(priceKey(r.profile))) {
    title = 'Compare prices to judge value';
    reason = 'Your value priority needs comparable prices. You can try your own prices in What-if analysis.';
  } else if (comparable.length && coverage >= 0.5) {
    if (eligible.length > 1 && eligible[0].score - eligible[1].score < 4) {
      title = 'A close call';
      reason = 'The leading fit scores are less than four points apart.';
    } else {
      title = eligible[0].name;
      reason = eligible.length === 1 ? 'The only option within your confirmed limits.' :
        'The highest estimated fit for the priorities you selected.';
    }
  }
  if (r.highStakes || coverage < 0.5 || !comparable.length || ['Compare prices to judge value','Check your requirements','No option meets your limits'].includes(title)) ranked.forEach(x=>{ x.score=null; });
  return {
    ranked,
    comparable,
    coverage,
    title,
    reason
  };
}
export function costEstimate(r, s, id) {
  const months = Math.min(120, Math.max(1, Math.round(s.months || 12)));
  const key = priceKey(r.profile),
    primary = valueFor(r, s, key, id);
  if (!finite(primary)) return null;
  const recurring = ['rent', 'monthly'].includes(key);
  const second = recurring ? r.rows.upfront?.[id]?.value : r.rows.monthly?.[id]?.value;
  const base = recurring ? primary * months : primary;
  const other = finite(second) ? second * (recurring ? 1 : months) : 0;
  return {
    months,
    total: Math.round(100 * (base + other + (s.extraMonthly[id] || 0) * months + (s.extraUpfront[id] || 0))) / 100
  };
}
