// Pair only complete observations with the same publisher, test, units and stated conditions.
export function benchmarkPairs(proposals, sources) {
  const groups = new Map();
  for (const p of (Array.isArray(proposals) ? proposals : []).slice(0, 24)) {
    const src = sources.find(
      (s) => s.id === p?.sourceId && s.optionId === p?.optionId && s.category === 'Independent review'
    );
    if (
      !src ||
      typeof p.quote !== 'string' ||
      p.quote.length > 300 ||
      typeof p.test !== 'string' ||
      p.test.length < 4 ||
      !Number.isFinite(p.value) ||
      p.value < 0 ||
      !['hours', 'minutes', 'points', 'fps', 'ms'].includes(p.unit)
    )
      continue;
    if (
      !src.excerpt.split(/[;\n]+|(?<=[.!?])\s+/).some((x) => x.trim() === p.quote) ||
      !p.quote.toLowerCase().includes(p.test.toLowerCase()) ||
      !/\b(?:tested|measured|scored|recorded|our test)\b/i.test(p.quote) ||
      /[?]|\b(?:about|estimated|not|up to|rumou?r|claimed|between)\b/i.test(p.quote)
    )
      continue;
    const quantity = new RegExp('\\b' + String(p.value).replace('.', '\\.') + '\\s+' + p.unit + '\\b', 'gi');
    if ([...p.quote.matchAll(quantity)].length !== 1) continue;
    let method = p.quote.replace(quantity, '[result]').toLowerCase();
    if (src.model) method = method.replaceAll(src.model.toLowerCase(), '[option]');
    const url = URL.parse(src.url);
    if (!url) continue;
    const key = JSON.stringify([url.hostname.replace(/^www\./, ''), p.test.toLowerCase(), p.unit, method]);
    const group = groups.get(key) || [];
    group.push({
      optionId: src.optionId,
      sourceId: src.id,
      value: p.value,
      unit: p.unit,
      test: p.test,
      quote: p.quote
    });
    groups.set(key, group);
  }
  return [...groups.values()].filter(
    (g) => g.length >= 2 && new Set(g.map((v) => v.optionId)).size === g.length
  );
}
