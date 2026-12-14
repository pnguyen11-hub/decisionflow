import {verifiedTestGroups} from './benchmarks.js';
// A test is relevant only to its actual workload. Do not promote a CPU
// score to gaming FPS, battery endurance, service quality or commute speed.
export function benchmarkFocus(test='') {
  if(/\b(?:battery|runtime|rundown|endurance|battery life)\b/i.test(test))return 'battery';
  if(/\b(?:fps|gaming|game|GPU|3DMark|graphics|frame rate)\b/i.test(test))return 'gaming';
  if(/\b(?:export|rendering|render|Cinebench|creative|encoding)\b/i.test(test))return 'creative';
  if(/\b(?:PCMark|Speedometer|productivity|office|multitasking|code compilation)\b/i.test(test))return 'productivity';
  if(/\b(?:noise|listening|audio|attenuation)\b/i.test(test))return 'audio';
  if(/\b(?:brightness|response time|display|refresh)\b/i.test(test))return 'display';
  if(/\b(?:latency|download|upload|throughput|network|Speedtest)\b/i.test(test))return 'network';
  if(/\b(?:commute|trip|travel time|journey)\b/i.test(test))return 'commute';
  if(/\b(?:processor|CPU|Geekbench|single.core|multi.core|daily|everyday|browsing)\b/i.test(test))return 'daily';
  return 'other';
}
export function relevantBenchmarkGroups(report,interests={}){
  const ids=report.options.map(o=>o.id);
  const focus=interests.performanceFocus||'daily';
  const hasMac=report.options.some(o=>/\b(?:MacBook|macOS|Mac mini|iMac)\b/i.test(o.name))||
    (report.sources||[]).some(s=>s.category==='Official'&&s.scopeSections?.some(p=>/operating system/i.test(p.heading)&&/^\s*[*#-]*\s*macOS\b/m.test(p.text)));
  const allWindows=report.options.every(o=>/\bWindows(?:\s+\d+)?\b/i.test(o.name)||
    (report.sources||[]).some(s=>s.optionId===o.id&&s.category==='Official'&&s.scopeSections?.some(p=>/operating system/i.test(p.heading)&&/^\s*[*#-]*\s*Windows\s+\d+\b/m.test(p.text))));
  const compatible=g=>!/\b(?:PCMark|3DMark Time Spy)\b/i.test(g[0].test)||!hasMac&&allWindows;
  const relevant=g=>focus==='battery'?benchmarkFocus(g[0].test)==='battery'&&
    /\b(?:battery (?:life|rundown|endurance|test)|runtime|endurance)\b/i.test(g[0].test)&&!/\b(?:charging|charge time|recharge)\b/i.test(g[0].test)&&
    g.every(m=>/\b(?:brightness|nits|cd\/m2)\b/i.test(m.method||m.quote||'')&&
      /\b(?:web|browsing|video|playback|workload|loop|idle|office)\b/i.test(m.method||m.quote||'')):
    benchmarkFocus(g[0].test)===focus||
    focus==='productivity'&&/\bGeekbench\s+\d/i.test(g[0].test)&&benchmarkFocus(g[0].test)==='daily';

  return verifiedTestGroups(report).filter(g=>Array.isArray(g)&&g.length===ids.length&&g.every(m=>m&&typeof m.test==='string'&&typeof m.unit==='string')&&ids.every(id=>g.some(m=>m.optionId===id))&&
    compatible(g)&&relevant(g)&&g.every(m=>m.test===g[0].test&&m.unit===g[0].unit&&m.method===g[0].method&&m.publisher===g[0].publisher&&m.sample===g[0].sample&&(!m.sample||['publisher test','aggregate'].includes(m.sample))&&Number.isFinite(m.value)&&m.value>0&&
      report.sources.some(s=>s.id===m.sourceId&&s.optionId===m.optionId&&
        ['Independent review','Benchmark database'].includes(s.category)&&typeof m.quote==='string'&&s.excerpt.includes(m.quote))))
    .sort((a,b)=>Number(benchmarkFocus(b[0].test)===focus)-Number(benchmarkFocus(a[0].test)===focus)||Number(/single.core/i.test(b[0].test))-Number(/single.core/i.test(a[0].test))||a[0].test.localeCompare(b[0].test));
}
