import { relevantBenchmarkGroups } from './performance.js';
import {metrics} from './domain.js';
import {suggestedCriteria,matchingBasis,criterionGroup} from './criteria.js';
import { meaningfulDifference } from './insights.js';
export const valuePriority = (s) =>
  /\b(?:price(?:.to.)?[- /]?performance|value for money|bang for (?:my |the )?buck|affordable|low(?:er)? cost|budget.friendly|best value|cost.effective)\b/i.test(
    s || ''
  );
export function initialWeights(report, priceKey) {
  return suggestedCriteria({...report,profile:report.profile||'general',options:report.options||[]}).weights;
}
export function practicalValue(r, s, costKey, valueFor) {
  if (r.options.length !== 2 || r.highStakes) return null;
  const options = r.options;
  const amount = (o) => valueFor(r, s, costKey, o.id);
  const havePrices = options.every((o) => amount(o) !== null);
  const comparablePrices = (costKey!=='total'||Boolean(s.compareTotals))&&matchingBasis(r,s,costKey);
  const relevant = Object.keys(r.rows)
    .filter(
      (k) =>
        k !== costKey && criterionGroup(k,s)!=='cost' &&
        !(r.profile==='laptop'&&['ram','ssd'].includes(k)&&options.some(o=>r.rows.price?.[o.id]?.purchaseConfiguration)) &&
        s.weights[k] > 0 &&
        metrics[k].direction &&
        matchingBasis(r,s,k) &&
        options.every((o) => Number.isFinite(r.rows[k][o.id].value)) &&
        meaningfulDifference(k,options.map(o=>r.rows[k][o.id].value))
    )
    .sort((a, b) => s.weights[b] - s.weights[a]);
  const names = options.map((o) => o.name);
  const assumed = costKey==='total'||options.some((o) => Number.isFinite(s.assumedPrices?.[o.id]) || s.adjustments?.[o.id]);
  let text,perDollar;
  const costHelp=costKey==='rent'?'Check a dated rent quote for the same room type, occupancy and lease dates.':
    costKey==='total'?'Enter the missing upfront and recurring costs in What-if analysis. Include the trip count and fare when relevant.':
    costKey==='monthly'?'Confirm the service period, fees and terms for both options.':null;
  if (!havePrices)
    text =
      costHelp||'A price premium cannot be checked yet. Enter prices for equivalent configurations in What-if analysis.';
  else if (!comparablePrices)
    text = costHelp||'Confirm the same configuration, condition and price basis in What-if analysis to compare value.';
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
          (['monthly', 'rent'].includes(costKey) ? ' per month' : costKey==='total'?' over '+s.months+' months':'') +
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
    if(!havePrices||!comparablePrices)
      text+=' If both meet your limits at the same cost, favor '+names[better]+' for this priority. If it costs more, compare the extra cost in What-if before deciding.';
    if (havePrices && comparablePrices && amount(options[better]) > amount(options[1 - better]))
      text +=
        ' The premium buys an advantage on this measure. Its value depends on how much that difference matters to you.';
    if (havePrices && comparablePrices && amount(options[better]) < amount(options[1 - better]))
      text += ' The lower-priced option also leads on this measure.';
    refs.push(...cells.flatMap((c) => c.claims.map((x) => x.sourceId)));
  } else text += ' The shared evidence does not establish a performance advantage.';
  if(r.insightInterests?.review||/\b(?:price(?:.to.)?[- /]?performance|processor|CPU|benchmark)\b/i.test(r.context||'')){
    const focus=r.insightInterests?.performanceFocus||'daily';
    const group=relevantBenchmarkGroups(r,{performanceFocus:focus})[0];
    if(group){
      text+=' '+group[0].test+': '+options.map(o=>{const m=group.find(m=>m.optionId===o.id);return o.name+' '+m.value+' '+m.unit;}).join(' vs ')+'. This measures only the stated test.';
      refs.push(...group.map(m=>m.sourceId));
      if(['points','fps'].includes(group[0].unit)&&havePrices&&comparablePrices&&options.every(o=>amount(o)>0)){
        const ratios=options.map(o=>({name:o.name,ratio:group.find(m=>m.optionId===o.id).value/amount(o)}));
        perDollar=group[0].test+' · '+(assumed?'at your assumed costs':'at the cited prices')+', '+
          ratios.map(x=>x.name+' '+x.ratio.toFixed(2)+' '+group[0].unit+' per dollar').join(' vs ')+'.';
        if(meaningfulDifference('performance',ratios.map(x=>x.ratio)))perDollar+=' '+[...ratios].sort((a,b)=>b.ratio-a.ratio)[0].name+' provides more measured performance per dollar in this test.';
        perDollar+=' This comparison applies only to the tested workload.';
        text+=' '+perDollar;
      }
    }else text+=' Comparable '+(focus==='daily'?'everyday use':focus)+' testing is still missing; specifications alone do not establish performance for that workload.';
  }
  return { text, refs: [...new Set(refs)], ...(perDollar&&{perDollar}) };
}
