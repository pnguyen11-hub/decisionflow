import { recheckLegacy } from './local-report.js';
import {profiles, criteriaFor} from './domain.js';
import {defaultSettings} from './scoring.js';

const prefix = 'df-report-v1:';
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
export function validReport(r) {
  if (r?.version!==1 || !/^[\w-]{1,80}$/.test(r.id||'') || typeof r.title!=='string' ||
      !Object.hasOwn(profiles,r.profile) || !Number.isFinite(Date.parse(r.date)) ||
      !['live','demo','documents'].includes(r.mode)) return false;
  if (!Array.isArray(r.options) || r.options.length<2 || r.options.length>4 ||
      !r.options.every(o=>typeof o?.name==='string' && /^o[1-4]$/.test(o.id)) ||
      new Set(r.options.map(o=>o.id)).size!==r.options.length) return false;
  if (!Array.isArray(r.warnings) || !Array.isArray(r.sources) || !object(r.rows)) return false;
  const ids=new Set(r.options.map(o=>o.id));
  if(!r.sources.every(s=>s && ids.has(s.optionId) && /^[su][1-9]\d*$/.test(s.id) &&
      [s.title,s.excerpt,s.category].every(v=>typeof v==='string')))return false;
  const keys=criteriaFor(r.profile,r.options.map(o=>o.name));
  return Object.keys(r.rows).length===keys.length && keys.every(k=>r.options.every(o=>{
    const cell=r.rows[k]?.[o.id];
    return cell && (cell.value===null || Number.isFinite(cell.value)) && Array.isArray(cell.claims) &&
      cell.claims.every(c=>r.sources.some(src=>src.id===c.sourceId&&src.optionId===o.id));
  }));
}
export function saved(store = localStorage) {
  const items = [];
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (!key?.startsWith(prefix)) continue;
    try {
      const x = JSON.parse(store.getItem(key));
      if (!validReport(x.report) || !object(x.settings)) continue;
      x.report=recheckLegacy(x.report);
      const defaults=defaultSettings(x.report);
      const settings={...defaults,...x.settings};
      for(const k of ['weights','ratings','checks','assumedPrices','adjustments','extraMonthly','extraUpfront','comparable']){
        if(!object(settings[k]))settings[k]=defaults[k];
      }
      items.push({...x,settings});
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


const recentKey = 'df-public-research-v2';
function publicReports(store) {
  try {
    const reports=JSON.parse(store.getItem(recentKey) || '[]');
    return Array.isArray(reports) ? reports.filter(validReport) : [];
  } catch { return []; }
}
export function rememberEvidence(report,store=localStorage) {
  if (!validReport(report) || report.mode!=='live' || report.context || report.requirements ||
    report.sources.some(s=>s.category==='User document')) return;
  try {
    const {allowance,...publicReport}=report;
    store.setItem(recentKey, JSON.stringify([publicReport,...publicReports(store).filter(r=>r.id!==report.id)].slice(0,3)));
  } catch {} // Server-side evidence remains available if the browser is full.
}

// Reuse locally saved public web evidence only when the options and profile match.
export function recentEvidence(options, profile, store = localStorage, now = Date.now()) {
  const signature = os => JSON.stringify(os.map(o => [o.name.trim().toLowerCase(), o.url || '']));
  const key = signature(options);
  return [...publicReports(store),...saved(store).map(x => x.report)].find(r => r.mode === 'live' && r.sources.some(s => s.url) && r.profile ===
    profile &&
    signature(r.options) === key && Date.parse(r.date) <= now && now - Date.parse(r.date) <= 7 * 86400000);
}
