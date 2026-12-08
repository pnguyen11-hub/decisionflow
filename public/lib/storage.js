const prefix = 'df-report-v1:';
export function validReport(r) {
  return r?.version === 1 && typeof r.id === 'string' && /^[\w-]{1,80}$/.test(r.id) && typeof r.title === 'string' && Array
    .isArray(r.options) && r.options.length >= 2 && r.options.length <= 4 && r.options.every(o => typeof o?.name ===
      'string' && typeof o?.id === 'string') && r.rows && Array.isArray(r.sources) && ['live', 'demo', 'documents']
    .includes(r.mode);
}
export function saved(store = localStorage) {
  const items = [];
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (!key?.startsWith(prefix)) continue;
    try {
      const x = JSON.parse(store.getItem(key));
      if (validReport(x.report) && x.settings) items.push(x);
    } catch {}
  }
  return items.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
}
export function save(report, settings, store = localStorage) {
  if (!validReport(report)) throw Error('This report could not be saved.');
  try {
    store.setItem(prefix + report.id, JSON.stringify({
      report,
      settings,
      updated: new Date().toISOString()
    }));
  } catch {
    throw Error('Browser storage is full or unavailable. Your open report is still here.');
  }
}
export function remove(id, store = localStorage) {
  store.removeItem(prefix + id);
}


// Reuse locally saved public web evidence only when the options and profile match.
export function recentEvidence(options, profile, store = localStorage, now = Date.now()) {
  const signature = os => JSON.stringify(os.map(o => [o.name.trim().toLowerCase(), o.url || '']));
  const key = signature(options);
  return saved(store).map(x => x.report).find(r => r.mode === 'live' && r.sources.some(s => s.url) && r.profile ===
    profile &&
    signature(r.options) === key && Date.parse(r.date) <= now && now - Date.parse(r.date) <= 7 * 86400000);
}
