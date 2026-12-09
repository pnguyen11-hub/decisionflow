import { metrics } from './domain.js';
export const valuePriority = (s) =>
  /\b(?:price.to.performance|value for money|bang for (?:my |the )?buck|affordable|low(?:er)? cost|budget.friendly|best value|cost.effective)\b/i.test(
    s || ''
  );
const priorities = [
  [/\b(?:everyday|daily use|personal use)\b/i, ['playback', 'listening', 'runtime', 'monthly', 'commute']],
  [/\b(?:carry|portable|portability|lightweight)\b/i, ['grams', 'weight']],
  [/\bbattery\b/i, ['playback', 'web', 'listening', 'runtime']],
  [/\b(?:long commute|short commute|travel time)\b/i, ['commute']],
  [/\b(?:space|spacious|room to work)\b/i, ['area']],
  [/\b(?:storage|large files)\b/i, ['capacity', 'ssd']]
];
export function initialWeights(report, priceKey) {
  const weights = {};
  const context = report.context || '';
  for (const k of Object.keys(report.rows)) {
    weights[k] = metrics[k].direction ? 3 : 0;
    if (!weights[k]) continue;
    if (
      priorities.some(([pattern, keys]) => pattern.test(context) && keys.includes(k)) ||
      context.toLowerCase().includes(metrics[k].label.toLowerCase())
    )
      weights[k] = 5;
    if (k === priceKey && valuePriority(context)) weights[k] = 5;
  }
  return weights;
}
export function practicalValue(r, s, costKey, valueFor) {
  if (r.options.length !== 2 || r.highStakes) return null;
  const options = r.options;
  const amount = (o) => valueFor(r, s, costKey, o.id);
  const havePrices = options.every((o) => amount(o) !== null);
  const comparablePrices = s.comparable[costKey] || r.mode === 'demo';
  const relevant = Object.keys(r.rows)
    .filter(
      (k) =>
        k !== costKey &&
        s.weights[k] > 0 &&
        metrics[k].direction &&
        (!['commute', 'trip', 'time', 'ssd'].includes(k) || s.comparable[k] || r.mode === 'demo') &&
        options.every((o) => Number.isFinite(r.rows[k][o.id].value)) &&
        r.rows[k][options[0].id].value !== r.rows[k][options[1].id].value
    )
    .sort((a, b) => s.weights[b] - s.weights[a]);
  const names = options.map((o) => o.name);
  const assumed = options.some((o) => Number.isFinite(s.assumedPrices?.[o.id]) || s.adjustments?.[o.id]);
  let text;
  if (!havePrices)
    text =
      'A price premium cannot be checked yet. Enter prices for equivalent configurations in What-if analysis.';
  else if (!comparablePrices)
    text = 'Confirm the same configuration, condition and price basis in What-if analysis to compare value.';
  else {
    const cheap = amount(options[0]) <= amount(options[1]) ? 0 : 1,
      high = 1 - cheap;
    const diff = Math.round(Math.abs(amount(options[0]) - amount(options[1])) * 100) / 100;
    text =
      (assumed ? 'At your assumed prices, ' : 'At the cited prices, ') +
      (diff
        ? names[high] +
          ' costs $' +
          diff.toLocaleString('en-US') +
          ' more' +
          (['monthly', 'rent'].includes(costKey) ? ' per month' : '') +
          '.'
        : 'both options cost the same.');
  }
  const refs = [];
  if (havePrices && comparablePrices)
    for (const o of options)
      if (!Number.isFinite(s.assumedPrices?.[o.id]))
        refs.push(...(r.rows[costKey]?.[o.id]?.claims || []).map((c) => c.sourceId));
  if (relevant.length) {
    const k = relevant[0],
      cells = options.map((o) => r.rows[k][o.id]),
      better = (cells[0].value - cells[1].value) * metrics[k].direction > 0 ? 0 : 1;
    text +=
      ' For ' +
      metrics[k].label.toLowerCase() +
      ', ' +
      names[better] +
      ' offers ' +
      cells[better].value +
      ' ' +
      metrics[k].unit +
      ' compared with ' +
      cells[1 - better].value +
      ' ' +
      metrics[k].unit +
      ' for ' +
      names[1 - better] +
      '.';
    if (['playback', 'streamed', 'web', 'video', 'runtime', 'listening'].includes(k))
      text += ' These are manufacturer ratings. Your daily use can differ.';
    if (havePrices && comparablePrices && amount(options[better]) > amount(options[1 - better]))
      text +=
        ' The premium buys an advantage on this measure. Its value depends on how much that difference matters to you.';
    if (havePrices && comparablePrices && amount(options[better]) < amount(options[1 - better]))
      text += ' The lower-priced option also leads on this measure.';
    refs.push(...cells.flatMap((c) => c.claims.map((x) => x.sourceId)));
  } else text += ' The shared evidence does not establish a performance advantage.';
  return { text, refs: [...new Set(refs)] };
}
