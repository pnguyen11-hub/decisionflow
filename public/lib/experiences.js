import {replayFindings} from './observations.js';
import {verifiedTestGroups} from './benchmarks.js';
import {benchmarkFocus} from './performance.js';
import {marketSources} from './market.js';

// A disagreement is only flagged between distinct statements about the
// same option and theme. No vote, average or population estimate is made.
const opposites={
  'Battery life':[
    [/\b(?:lasted|lasts) (?:all day|a full day|through the day)/i,/\b(?:drained|died|ran out) (?:before|by) (?:lunch|noon|midday|afternoon)/i,
      'These accounts cannot tell you whether one charge will cover your day. If a midday top-up would be difficult, compare screen time, apps and signal conditions with your routine.']],
  'Comfort and fit':[
    [/\bcomfortable\b/i,/\b(?:uncomfortable|pinched|hurt|hurts)\b/i,
      'Comfort may change over a long session. Try it for as long as you normally use it and check for pressure.'],
    [/\bquiet\b/i,/\bnoisy\b/i,
      'Noise at your usual hours may matter more than either impression. Check the same location and time of day.'],
    [/\b(?:stayed in|fit stayed secure)\b/i,/\b(?:slipped|fell out)\b/i,
      'A secure fit for one person may slip for another. Try the same activity with the size you would use.']],
  'Reliability':[
    [/\breliable\b/i,/\bunreliable\b/i,
      'These accounts cannot establish a failure rate. Check support and replacement terms if downtime would disrupt your work.'],
    [/\bstable connection\b/i,/\b(?:disconnects|disconnected)\b/i,
      'An interruption may matter most during calls or transfers. Test the connection with your devices in your usual location.']],
  'Daily use':[
    [/\b(?:easy|intuitive)\b/i,/\b(?:difficult|confusing)\b/i,
      'The task and the user’s experience may differ. Try your most frequent task without help and see where you get stuck.']]
};
export function disagreementAdvice(items){
  const patterns=opposites[items[0]?.topic];
  if(!Array.isArray(patterns))return '';
  const clear=items.filter(i=>i.kind!=='Independent test'&&i.topic===items[0].topic&&i.optionId===items[0].optionId&&
    !/\b(?:not|never|no|hardly|without|cannot|\w+n['’]t)\b/i.test(i.quote));
  for(const [a,b,advice] of patterns){
    if(clear.some(m=>a.test(m.quote)&&!b.test(m.quote))&&clear.some(m=>b.test(m.quote)&&!a.test(m.quote)))return advice;
  }
  return '';
}
export const accountsDiffer=items=>Boolean(disagreementAdvice(items));
export function experienceThemes(r){
  const sources=marketSources(r.sources||[],r.profile).filter(x=>!x.localIdentity?.contextOnly&&
    r.options.some(o=>o.id===x.optionId&&(!x.model||x.model===o.name)));
  const entries=new Map();
  function theme(topic){
    if(!entries.has(topic))entries.set(topic,{topic,tests:[],items:[]});
    return entries.get(topic);
  }
  for(const group of verifiedTestGroups({...r,sources})){
    const topic=({battery:'Battery life',audio:'Audio and calls',commute:'Travel',display:'Display'})[benchmarkFocus(group[0].test)]||
      (/charg/i.test(group[0].test)?'Battery life':'Performance');
    theme(topic).tests.push(group);
  }
  for(const f of replayFindings(sources)){
    if(!sources.some(s=>s.id===f.sourceId&&s.optionId===f.optionId&&s.excerpt.includes(f.quote)))continue;
    const entry=theme(f.topic);
    if(f.kind==='Independent test'&&entry.tests.some(group=>group.some(m=>m.sourceId===f.sourceId&&m.quote===f.quote)))continue;
    entry.items.push(f);
  }
  return [...entries.values()];
}
