import {experienceThemes,disagreementAdvice} from '../lib/experiences.js';
import {marketSources} from '../lib/market.js';
import {decisionBrief,factorHelp} from '../lib/decision-brief.js';
import {scenario} from '../lib/scenario.js';
import {decisionEvidence} from '../lib/decision-evidence.js';
import {reviewComparisons,reviewLimit,duration,sourceSummary} from '../lib/review-context.js';
import {verifiedTestGroups} from '../lib/benchmarks.js';
import {officialDocumentDetails} from '../lib/document-records.js';
import {compatibilityEvidence,compatibilitySummary,plainEvidence} from '../lib/compatibility.js';
import { groups, criterionInfo, criterionGroup, priorityList, addPriority, removePriority, mixedDecision, matchingBasis } from '../lib/criteria.js';
import {purchaseProfiles} from '../lib/research-plan.js';
import {benchmarkFocus} from '../lib/performance.js';
import { insightCandidates, selectInsights, meaningfulDifference } from '../lib/insights.js';
import { practicalValue } from '../lib/preferences.js';
import { allowanceView } from './allowance.js';
import {
  metrics,
  publicURL
} from '../lib/domain.js';
import {
  score,
  valueFor,
  priceKey,
  defaultSettings, needsBasis, performanceCriterion
} from '../lib/scoring.js';
import {
  main,
  html,
  mount,
  money,
  number,
  prettyDate,
  identity,
  announce
} from './view.js';
import {
  save
} from '../lib/storage.js';
const tabs = {
  overview: 'Overview',
  comparison: 'Comparison',
  experiences: 'Experiences',
  evidence: 'Evidence',
  priorities: 'Your priorities',
  whatif: 'What-if analysis'
};

function format(key, value) {
  const unit = metrics[key].unit;
  if (value === null) return 'Unknown';
  if (['web','video','playback','streamed','listening'].includes(key)) return 'Up to ' + number(value) + ' hours';
  return unit.startsWith('USD') ? money(value) + unit.slice(3) : number(value) + ' ' + unit;
}
const sourceButton = id =>
  html`<button class="citation" data-source="${id}" aria-label="Inspect source ${id}">${id.toUpperCase()}</button>`;
const refs = cell => [...new Set([...cell.claims,...(cell.configurationClaims||[])].map(c => c.sourceId))].map(sourceButton);

function quality(cell) {
  return html`<small class="quality">${cell.status}</small>`;
}

function supportedSources(r){
  return new Set(marketSources(r.sources,r.profile).filter(x=>
    r.options.some(o=>o.id===x.optionId&&(!x.model||x.model===o.name))).map(x=>x.id));
}
function ranking(r,s,result=score(r,s),brief=decisionBrief(r,s,result)) {
  const label=k=>criterionInfo(k,s)?.label||k;
  const measurement=m=>{
    const measured=result.measured?.[m.key];
    const title=measured?.label||(m.basis?(m.key==='ram'?'Offered memory':'Offered storage'):label(m.key));
    const unit=measured?.unit||(m.key==='performance'?performanceCriterion(r)?.unit:criterionInfo(m.key,s)?.unit);
    return html`<span>${title} ${number(m.value)} ${unit} ${m.sourceIds.map(sourceButton)} </span>`;
  };
  const total=result.groups.reduce((n,g)=>n+g.weight,0);
  const issues=result.ranked.filter(x=>x.issues.length);
  const line=item=>html`<p>${item.text} ${item.refs.map(sourceButton)}</p>`;
  return html`<div class="verdict"><p class="eyebrow">${r.highStakes?'Important limits':result.definitive?'Best fit for your priorities':'What this means for you'}</p>
    <h2>${brief.title}</h2>
    ${brief.lines.map(line)}
    ${issues.map(x=>html`<p class="fine"><b>${x.name} · ${x.state}</b> ${x.issues.map(i=>i.detail).join(' ')}</p>`)}
    <p class="next-action"><b>Next step</b><br>${brief.next}</p>
    ${brief.ai?html`<small>AI-assisted interpretation · AI selected a connection between findings. Evidence, costs and limits were checked locally.</small>`:''}
    ${result.assumed?html`<p class="fine">Includes your assessments or cost assumptions. Research is unchanged.</p>`:''}
    <details class="method"><summary>Why this result? · ${Math.round(result.coverage*100)}% priority-weighted coverage</summary>
    <p><b>${result.title}</b> · ${result.reason}</p>
    <div class="scorelist">${result.ranked.map(x=>html`<div><div><b>${x.name}</b><span>${x.state==='Eligible'?'':x.state+' · '}${x.score===null?'Unscored':number(Math.round(x.score))+' / 100'}</span></div>${x.score===null?'':html`<meter min="0" max="100" value="${x.score}" aria-label="${x.name} fit estimate"></meter>`}${x.issues.map(issue=>html`<small>${issue.label}: ${issue.detail}</small>`)}</div>`)}</div>
    <p>${total?'Comparable evidence or your inputs cover '+number(total*result.coverage)+' of '+total+' priority weight points.':'No priorities have weight.'} ${result.missing.length?'Missing or unmatched · '+result.missing.map(label).join(', ')+'.':''}</p>
    <p>Each group gets its highest importance once. Within the group, the share of selected weight with comparable values determines how much counts. Minor gaps count as ties. The best value gets 100 and other values lose points in proportion to the gap. A strict limit can rule out an option regardless of fit.</p>
    ${result.groups.map(g=>html`<p><b>${g.label}</b> · ${number(g.weight*g.coverage)} of ${g.weight} covered<br><small>${g.keys.map(k=>label(k)+(result.measured?.[k]?' ('+result.measured[k].label.toLowerCase()+')':'')+(g.missing.includes(k)?' — unscored':'')).join(', ')}</small>${g.id==='cost'&&g.keys.includes('total')?html`<small>Horizon total replaces its component costs.</small>`:''}</p>`)}
    ${(r.highStakes?[]:result.ranked.filter(x=>x.state==='Eligible')).map(x=>html`<div><b>${x.name}</b>${x.parts.length?html`<ul class="findings">${x.parts.map(p=>html`<li>${groups[p.group]}: ${number(p.fit)}/100 on available evidence.${p.measurements.some(m=>m.withinThreshold)?' Small differences treated as equal.':''}<small>${p.measurements.map(measurement)}</small></li>`)}</ul>`:html`<p class="fine">No weighted comparable evidence.</p>`}</div>`)}
    <p class="fine">Fit reflects your chosen priorities. A ranking needs at least 65% coverage, all critical priorities and a lead that the missing evidence cannot overturn.</p></details></div>`;
}

function valueNote(r,s,result=score(r,s)) {
  if(r.highStakes||result.ranked.some(o=>o.state!=='Eligible'))return '';
  const cost=scenario(r,s);
  if(!cost.text||cost.commitment)return '';
  const key=s.weights.total>0||mixedDecision(r).combinedCosts?'total':priceKey(r.profile);
  const value=practicalValue(r,s,key,valueFor),allowed=supportedSources(r);
  // The brief already explains the cost gap. Show only a distinct, checked
  // benchmark-per-dollar comparison here, never an empty accordion.
  if(!value?.perDollar||value.refs.some(id=>!allowed.has(id)))return '';
  return html`<p class="noteline"><b>Measured performance per dollar</b> ${value.perDollar} ${[...new Set([...cost.refs,...value.refs])].map(sourceButton)}</p>`;
}
function unmatchedTests(r){
  const focus=r.insightInterests?.performanceFocus||'daily',tests=r.pairedTests||[];
  return (r.benchmarkObservations||[]).filter(m=>(benchmarkFocus(m.test)===focus||focus==='productivity'&&/Geekbench/i.test(m.test))&&
    !tests.some(g=>g.some(p=>p.sourceId===m.sourceId&&p.test===m.test))&&r.sources.some(src=>src.id===m.sourceId&&src.optionId===m.optionId&&src.excerpt.includes(m.quote))).slice(0,4);
}
function unmatchedSummary(r){
  const unmatched=unmatchedTests(r);
  return unmatched.length?html`<p class="fine">Unpaired performance observations (not used to compare speed or value): ${unmatched.map(m=>html`<span>${r.options.find(o=>o.id===m.optionId)?.name}: ${m.test} · ${number(m.value)} ${m.unit} (${m.sample}${m.processor?', '+m.processor:''}${m.samples?', '+number(m.samples)+' submitted results':''}) ${sourceButton(m.sourceId)} </span>`)}</p>`:'';
}
const operatorView=()=>globalThis.document?.querySelector('meta[name="df-operator"]')?.content==='yes';
function otherDifferences(r,s,result,brief) {
  if(r.highStakes||result.ranked.some(o=>o.state!=='Eligible'))return '';
  const allowed=supportedSources(r),seen=new Set(['cost',...(brief.covered||[])]);
  const candidates=insightCandidates(r,{...r.insightInterests,priorityKeys:result.comparable.filter(k=>s.weights[k]>=4)},s)
    .filter(c=>{
      if(!c.sourceIds.every(id=>allowed.has(id)))return false;
      if(c.id==='processor-identity')return !seen.has('performance');
      if(!c.keys.length||c.id==='basics')return false;
      return c.keys.every(k=>result.comparable.includes(k)&&!result.measured?.[k]&&!seen.has(criterionGroup(k,s))&&
        !(r.profile==='laptop'&&['ram','ssd'].includes(k)&&r.options.some(o=>r.rows.price?.[o.id]?.priceBasis))&&
        matchingBasis(r,s,k)&&r.options.every(o=>r.rows[k][o.id].status!=='Conflict')&&
        meaningfulDifference(k,r.options.map(o=>r.rows[k][o.id].value)));
    });
  // One additional comparison per group, instead of mirrored descriptions
  // for the winner and runner-up plus another set of insight cards.
  const selected=selectInsights(candidates,r.insightSelection,s.weights).filter(c=>{
    const group=c.keys.length?criterionGroup(c.keys[0],s):'performance';
    if(seen.has(group))return false;
    seen.add(group);return true;
  });
  return selected.length?html`<section><h2 class="subhead">Other differences</h2><div class="cards">${selected.map(c=>html`<article class="panel"><p>${plainEvidence(c.text)} ${c.sourceIds.map(sourceButton)}</p><small>${c.limitation}</small></article>`)}</div></section>`:'';
}
function stageUsage(report) {
  if (report.replay && report.tavilyCredits === 0 && report.workersAICalls === 0)
    return html`<p class="fine">${report.recordedReplay?'Rebuilt with saved evidence and recorded AI responses':'Rebuilt from cached evidence'} · 0 Tavily credits · 0 live Workers AI calls, including readiness.</p>`;
  if (!report.stages?.length) return '';
  return html`<details class="preferences"><summary>Credits used by stage</summary><ul>${report.stages.map(x=>html`<li>${x.optionId?x.optionId.split('+').map(id=>report.options.find(o=>o.id===id)?.name||'').join(' and ')+' · ':''}${x.stage} · ${x.tavilyCredits??'unknown'} Tavily credits${x.workersAICalls!==undefined?' · '+x.workersAICalls+' Workers AI calls':''}${Number.isFinite(x.neurons)?' · '+number(x.neurons)+' Neurons':''} ${x.status?'('+x.status+')':''}</li>`)}</ul></details>`;
}
function researchRecord(r,s,result){
  const cells=Object.values(r.rows).flatMap(Object.values);
  const filled=cells.filter(c=>Number.isFinite(c.value)&&!['Unknown','Conflict'].includes(c.status));
  const manual=filled.filter(c=>c.status==='User-provided').length;
  const gap=result.missing.map(k=>criterionInfo(k,s).label);
  const total=result.groups.reduce((n,g)=>n+g.weight,0);
  const eligible=result.ranked.filter(o=>o.state==='Eligible').length;
  const measured=Object.values(result.measured||{}).map(m=>m.label.toLowerCase());
  const summary=r.mode==='live'&&sourceSummary(r);
  return html`<aside class="panel record"><p class="eyebrow">Research record</p>
    <div><strong>${filled.length}/${cells.length}</strong><span>Basic measurements</span></div>
    <p class="fine">${Object.keys(r.rows).length} basic rows × ${r.options.length} options. ${manual?manual+' supplied by you. ':''}This counts filled values, including descriptive facts, regardless of priority.</p>
    <div><strong>${Math.round(result.coverage*100)}%</strong><span>Priority-weighted coverage</span></div>
    <p class="fine">${total?'Comparable inputs cover '+number(total*result.coverage)+' of '+total+' priority weight points. Related measures share a group weight.':'No priorities are selected.'} ${measured.length?'Includes '+measured.join(' and ')+'.':''}</p>
    ${eligible&&eligible<r.options.length?html`<p class="fine">Coverage uses only the ${eligible} of ${r.options.length} options that currently meet your limits.</p>`:''}
    ${gap.length?html`<p class="fine"><b>Still unscored</b> · ${gap.join(', ')}.</p>`:''}
    ${summary&&reviewComparisons(r).length?html`<p class="fine">Review tables and individual impressions help explain trade-offs. Only measurements with matching conditions can add scoring weight.</p>`:''}
    <div><strong>${r.sources.length}</strong><span>Source records</span></div>
    ${summary?html`<p class="fine">${summary.urls} distinct public links. ${summary.articles} review article${summary.articles===1?'':'s'} from ${summary.publishers} publisher${summary.publishers===1?'':'s'} contributed observations or tests. A page can have a record for each option.</p>`:''}
    <div><b>${prettyDate(r.date)}</b><span>Report date</span></div></aside>`;
}
function researchQuality(r) {
  if(r.mode!=='live')return '';
  const rejected=r.analysisStatus?.rejected??Math.max(0,(r.analysisStatus?.proposed||0)-(r.analysisStatus?.accepted||0));
  const dropped=r.sourceDiagnostics?.filter(x=>x.status==='rejected').length||0;
  return html`<details class="method"><summary>Research diagnostics</summary><p>${rejected} rejected AI facts · ${dropped} rejected page matches. ${plainEvidence(r.analysisStatus?.reason||'')}</p></details>`;
}
function compatibilityNote(r){
  if(!r.insightInterests?.compatibility&&!/\b(?:compatib\w*|software support|coding|programming|operating system)\b/i.test(r.context||''))return '';
  const facts=compatibilityEvidence(r);
  const options=officialDocumentDetails(r.sources||[]).filter(d=>d.key==='os');
  return html`<section class="panel"><h3>Software and operating-system compatibility</h3>${options.map(d=>html`<p><b>${r.options.find(o=>o.id===d.optionId)?.name}</b> · Available systems: ${d.names.join('; ')}. ${sourceButton(d.sourceId)}<small>Manufacturer options; installed software has not been confirmed.</small></p>`)}${facts.map(x=>html`<p><b>${r.options.find(o=>o.id===x.optionId)?.name}</b> · ${compatibilitySummary(x)} ${sourceButton(x.sourceId)}<small>${x.limitation}</small></p>`)}<p class="fine">No app-specific compatibility or license is assumed. Check your required apps and confirm the shared goal in Your priorities.</p></section>`;
}
function nextSteps(r,s,result,brief){
  if(r.mode==='demo'||r.highStakes)return '';
  const steps=[];
  for(const x of result.ranked){
    const option=r.options.find(o=>o.id===x.id);
    const missing=Object.entries(r.rows).filter(([k,row])=>k!==priceKey(r.profile)&&row[x.id]?.value==null&&(s.weights[k]>=4||s.limits[k])).map(([k])=>metrics[k].label.toLowerCase());
    if(missing.length)steps.push(html`<li><b>${option.name}:</b> Find ${missing.join(', ')} ${r.profile==="housing"?"in a lease quote or route estimate":r.profile==="transport"?"using quotes for your route and travel dates":"from a matching listing or provider"}.</li>`);
  }
  const price=priceKey(r.profile);
  if(r.options.some(o=>r.rows[price]?.[o.id]?.value==null)){
    const limits=['ram','ssd'].filter(k=>s.limits[k]?.operator==='min').map(k=>s.limits[k].value+' GB '+(k==='ram'?'RAM':'SSD'));
    if(r.profile==='housing')steps.push(html`<li>Ask the property for a dated quote for the same lease dates and room type. Confirm whether rent is per person or for the whole unit, then check required fees and availability.</li>`);
    else if(r.profile==='transport')steps.push(html`<li>Get a one-way fare for the route and departure time you plan to use. For a car, check the purchase price, insurance and running costs. Try your trip count and time horizon in What-if analysis.</li>`);
    else if(r.profile==='service')steps.push(html`<li>Check the provider’s price for your location and plan tier, including setup fees, contract length and the rate after any discount ends.</li>`);
    else if(brief.matchedStorageCheck)steps.push(html`<li>Confirm taxes and fees at checkout. Exclude prices that require a trade-in, activation or carrier contract. Try the final amounts in What-if.</li>`);
    else if(r.profile==='phone'&&r.insightInterests?.purchaseCondition==='new')steps.push(html`<li>Compare new, unlocked phones at the same storage size. Confirm stock, taxes and fees at checkout without a trade-in, activation or carrier contract.</li>`);
    else steps.push(html`<li>Check an in-stock offer${limits.length?' with '+limits.join(' and '):''}${Number.isFinite(s.budget)?' within your '+money(s.budget)+' limit':''}. Record the exact configuration, condition, total price and terms. Enter confirmed details as assumptions in What-if analysis if needed.</li>`);
  }
  if(purchaseProfiles.has(r.profile)&&result.missing.includes('performance')&&!brief.covered?.includes('performance'))steps.push(html`<li>Find the same benchmark and version for both options, with equivalent test methods. Do not compare results from different tests.</li>`);
  if(result.missing.includes('batteryTest'))steps.push(html`<li>Check independent battery tests using the same workload and display brightness.</li>`);
  if(result.missing.some(k=>s.customPriorities?.[k]?.label==='Remaining software support'))
    steps.push(html`<li>Check for published security update dates covering your ${s.months}-month plan. A newer model alone does not guarantee longer support.</li>`);
  else if(result.missing.some(k=>criterionGroup(k,s)==='compatibility'))steps.push(html`<li>Check required apps, operating systems and licenses. Record your assessment in Your priorities.</li>`);
  if(!steps.length&&!result.ranked.some(x=>x.issues.length))return '';
  return html`<section class="panel"><h3>What to check before deciding</h3><ul class="findings">${steps}${result.ranked.some(x=>x.issues.length)?html`<li>Review the budget and strict requirements. An unknown or unconfirmed requirement is not a pass.</li>`:''}</ul><button type="button" class="quiet" data-section="evidence">Add source or information</button> <button type="button" class="quiet" data-section="whatif">Try your own costs</button></section>`;
}
function overview(r,s) {
  const result=score(r,s),brief=decisionBrief(r,s,result);
  const warnings=r.warnings.filter(w=>operatorView()||!/\bAI\b|Tavily|API|credit|provider|extract|retry|cached|neuron/i.test(w));
  return html`<section class="overviewgrid">${ranking(r,s,result,brief)}${researchRecord(r,s,result)}</section>
    ${valueNote(r,s,result)}${otherDifferences(r,s,result,brief)}
    ${r.mode==='live'&&purchaseProfiles.has(r.profile)&&r.insightInterests?.purchaseCondition?html`<p class="fine">Purchase scope · ${r.insightInterests.purchaseCondition==='any'?'Any matching condition · lowest combined verified same-basis offer':r.insightInterests.purchaseCondition+' only'} · U.S. market (USD), one-time sticker prices before unspecified taxes and fees.</p>`:''}
    ${nextSteps(r,s,result,brief)}
    ${operatorView()?html`<details class="method"><summary>Research details</summary>${researchQuality(r)}${stageUsage(r)}</details>${r.allowance?html`<details class="preferences"><summary>Private testing allowance at the time of research</summary>${allowanceView(r.allowance)}</details>`:''}`:''}
    ${r.context?html`<div class="noteline"><b>Your goals and preferences</b><p>${r.context}</p></div>`:''}
    ${compatibilityNote(r)}
    ${warnings.length?html`<h2 class="subhead">Limits of this comparison</h2><ul class="notes">${warnings.map(w=>html`<li>${w}</li>`)}</ul>`:''}`;
}

function manufacturerDetails(r){
  const details=officialDocumentDetails(r.sources||[]);
  if(!details.length)return '';
  const describe=d=>{
    if(d.key==='display')return html`<b>Display options</b> · ${d.sizes.join(', ')} inches across ${d.rows} listed configurations.`;
    if(d.max)return html`<b>Maximum supported memory</b> · ${number(d.max)} GB. Installed or base memory remains unconfirmed.`;
    if(d.key==='ssd')return html`<b>Storage offerings</b> · ${d.sizes.join(', ')} GB. Not a confirmed purchase configuration.`;
    if(d.key==='processor')return html`<b>Processor options</b> · ${d.names.join('; ')}.`;
    if(d.key==='os')return html`<b>Operating-system options</b> · ${d.names.join('; ')}. Confirm the installed system and required apps.`;
    if(d.key==='weight')return html`<b>Starting weight by configuration</b><ul class="findings">${d.configurations.map(c=>html`<li>${c.label.replace(/^Models? with /i,'')} · from ${number(c.kg)} kg</li>`)}</ul>`;
    if(d.key==='battery')return html`<b>Manufacturer battery tests, by configuration</b><ul class="findings">${d.configurations.map(c=>html`<li><b>${c.label}</b> · ${c.details}<small>${c.tests.map(t=>t.method+': up to '+t.hours+' hours'+(t.idleHours?' (idle '+t.idleHours+' hours)':'')+' at '+t.nits+' nits').join('; ')}</small></li>`)}</ul><small>Different methods, settings and configurations are not interchangeable; these tests do not establish comparable web or streaming battery life.</small>`;
    return '';
  };
  return html`<section class="reportsection"><h3>Manufacturer configuration details</h3><p class="fine">Available options, maximum capacities and test configurations are not confirmed purchase offers and do not establish strict hardware or budget eligibility.</p>${r.options.map(o=>{const ds=details.filter(d=>d.optionId===o.id);return ds.length?html`<article class="panel"><h4>${o.name}</h4><ul class="findings">${ds.map(d=>html`<li>${describe(d)} ${sourceButton(d.sourceId)}</li>`)}</ul></article>`:'';})}</section>`;
}
function reportNotes(r){
  const entries=[];
  for(const n of r.evidenceNotes||[]){
    const source=r.sources.find(x=>x.id===n.sourceId&&x.optionId===n.optionId);
    if(!source?.excerpt.includes(n.quote))continue;
    const text=plainEvidence(n.quote).replace(/(\d)to /g,'$1 to ');
    const sentences=text.split(/(?<=[.!?])\s+(?=[A-Z])/);
    let summary=sentences[0];
    let topic='Details';
    if(/\$/.test(text)&&/rent|apartment/i.test(text)){
      topic='Advertised housing costs';
      if(/required monthly fees/i.test(text))summary+=' Confirm which required fees are included.';
    }else if(/\bmpg\b|miles per gallon/i.test(text)){
      topic='Fuel economy';
      summary=sentences.find(x=>/\bmpg\b|miles per gallon/i.test(x))||summary;
    }else if(/tips|fare/i.test(text))topic='Fare estimates';
    else if(/located at/i.test(text))topic='Location';
    else if(/lounge|amenities/i.test(text)){
      topic='Amenities';
      summary=sentences.find(x=>/lounge/i.test(x))||summary;
    }else if(/reliability|maintenance/i.test(text))topic='Ownership';
    else if(/configuration/i.test(n.kind))topic='Available options';
    if(summary.length>260||/vibrant and convenient|luxury living|the most common way/i.test(summary))continue;
    const label=n.kind==='Estimate'?'Estimated':n.kind==='Range'?'Reported range':'Reported';
    entries.push({...n,topic,label,summary});
  }
  return entries;
}

function sourceNote(n){
  return html`<p><b>${n.label}</b> · ${n.summary} ${sourceButton(n.sourceId)}</p>`;
}

function backgroundRows(r){
  const entries=reportNotes(r);
  return [...new Set(entries.map(n=>n.topic))].map(topic=>html`<tr><th scope="row">${topic}<small>Excluded from scoring</small></th>${r.options.map(o=>{
    const notes=entries.filter(n=>n.topic===topic&&n.optionId===o.id);
    const unrelated=r.profile==='transport'&&((topic==='Fuel economy'&&/rideshare|use .* rides/i.test(o.name))||(topic==='Fare estimates'&&/^(buy|own) /i.test(o.name)));
    return html`<td>${notes.length?notes.map(sourceNote):unrelated?'Not applicable':'Unknown'}</td>`;
  })}</tr>`);
}

function factorUse(f,s,result){
  const key=f.key,metric=result.measured?.[key];
  if(metric){
    const limit=metric.topic==='smoothness'?'Actual motion depends on the app and power mode.':
      metric.topic==='endurance'?'Runtime applies to this workload only.':'Only the recorded test conditions apply.';
    return 'Counts in '+groups[metric.group]+' as '+metric.label.toLowerCase()+' ('+metric.unit+'). '+limit;
  }
  const p=s.customPriorities?.[key];
  if(!p)return 'Context only. Use the separate cost controls to compare terms.';
  if(result.comparable.includes(key))return 'Your own ratings count. The source passages are for context.';
  if(s.limits?.[key])return 'This limit requires your 1–5 ratings. Measurements cannot satisfy it.';
  if(Object.values(p.ratings||{}).some(v=>v?.value!=null||v?.sourceId))return 'Finish rating each option and choose a basis. Ratings and measurements cannot be mixed.';
  if(f.status==='Conflicting results')return 'Unscored. The sources disagree on a measurement.';
  if(f.topic==='camera')return 'Unscored. Resolution alone cannot establish image quality or lens flexibility.';
  if(f.topic==='endurance'&&!f.comparable.length)return 'Unscored. Everyday runtime needs a matched workload at a comparable brightness.';
  if(f.topic==='smoothness'&&!f.comparable.length)return 'Unscored. A review or an adaptive ceiling cannot establish two native panel rates.';
  if(f.topic==='support')return 'Unscored. Check documented support dates before assessing long-term use.';
  if(f.topic==='charging'&&!f.comparable.length)return (f.status==='Conditions not matched'?
    'Unscored. The measurement conditions differ or are incomplete. ':'Unscored. ')+'Compare the same charge range with equivalent chargers.';
  if(f.status==='Conditions not matched')return 'Unscored. The measurement conditions differ or are incomplete.';
  if(f.topic==='export'&&f.comparable.length)return 'One timed task cannot count twice or establish sustained speed. Check repeated exports.';
  if(f.comparable.length)return 'Context only. A score needs one unambiguous measurement that is not counted elsewhere.';
  return 'Unscored. A personal judgment needs your ratings. Missing evidence and individual accounts cannot supply a score.';
}
function factorRows(r,s,readings,result,context){
  return readings.map(f=>html`<tr><th scope="row">${f.label}
    <small>${f.essential?'Important to confirm':'Additional detail'} · ${f.status==='Missing'&&context.some(m=>m.topic===f.topic)?'Review figures only':f.status}</small>
    <small>${factorUse(f,s,result)}</small></th>${r.options.map((o,i)=>{
      const records=f.records.filter(m=>m.optionId===o.id);
      if(f.topic==='camera')records.sort((a,b)=>Number(b.unit==='MP')-Number(a.unit==='MP'));
      const reports=context.filter(m=>m.topic===f.topic);
      const line=m=>html`<p><b>${m.kind}</b> · ${m.test?m.test+' · ':''}${Number.isFinite(m.value)?(m.label?m.label+' · ':'')+number(m.value)+' '+m.unit:m.text||plainEvidence(m.quote)} ${sourceButton(m.sourceId)}
        ${m.method||m.basis||m.limitation?html`<small>${m.method||m.basis||m.limitation}</small>`:''}</p>`;
      return html`<td>${reports.map(m=>reviewCell(m,i))}${records.length?records.slice(0,2).map(line):reports.length?'':'Unknown'}${records.length>2?html`<details><summary>More evidence (${records.length-2})</summary>${records.slice(2).map(line)}</details>`:''}</td>`;
    })}</tr>`);
}
function reviewCell(m,i){
  return html`<p><b>${m.unit==='minutes'?duration(m.values[i]):number(m.values[i])+' '+m.unit}</b> ${sourceButton(m.refs[i])}
    <small>${m.publisher} · ${reviewLimit(m)}</small></p>`;
}
function comparison(r,s) {
  const allowed=supportedSources(r),result=score(r,s);
  const context=reviewComparisons(r);
  const readings=decisionEvidence(r,s).map(f=>({...f,group:criterionGroup(f.key,s)}));
  const tests=verifiedTestGroups(r).filter(g=>!readings.some(f=>f.records.some(m=>m.sourceId===g[0].sourceId&&m.test===g[0].test)));
  const grouped=new Map();
  const section=group=>{
    if(!grouped.has(group))grouped.set(group,{group,keys:[],factors:[],tests:[],reports:[],importance:0});
    return grouped.get(group);
  };
  for(const key of Object.keys(r.rows))section(criterionGroup(key,s)).keys.push(key);
  for(const f of readings)section(f.group).factors.push(f);
  for(const m of context)if(s.weights.performance&&['cpu','graphics','export'].includes(m.topic)&&
    !readings.some(f=>f.topic===m.topic))section('performance').reports.push(m);
  for(const g of tests)section(({battery:'battery',commute:'travel',display:'display'})[benchmarkFocus(g[0].test)]||'performance').tests.push(g);
  const sections=[...grouped.values()];
  for(const row of sections)row.importance=Math.max(0,...row.keys.map(k=>s.limits[k]?6:s.weights[k]||0),
    ...row.factors.map(f=>f.weight),row.tests.length||row.reports.length?s.weights.performance||0:0);
  sections.sort((a,b)=>b.importance-a.importance);
  const background=backgroundRows(r);
  return html`<h2>Side by side.</h2><p class="lede">Your most important factors come first. Matched measurements can count in their original units. Opinions remain separate.</p>
    <div class="tablewrap" data-options="${r.options.length}" tabindex="0" aria-label="Scrollable comparison table"><table><thead><tr><th scope="col">Decision factor</th>${r.options.map(o=>html`<th scope="col">${o.name}</th>`)}</tr></thead>
    ${sections.map(({group,keys,factors,tests,reports})=>html`<tbody>
      <tr class="factor-group"><th scope="rowgroup" colspan="${r.options.length+1}">${groups[group]}<small>${factorHelp(group,r,s,readings)}</small></th></tr>
      ${keys.map(k=>{const row=r.rows[k];return html`<tr><th scope="row">${metrics[k].label}<small>${metrics[k].basis}</small>
          ${!matchingBasis(r,s,k)&&r.options.every(o=>Number.isFinite(row[o.id].value))?html`<small>Terms or conditions unmatched · excluded from comparison</small>`:''}
          ${s.weights[k]>=4||s.limits[k]?html`<small>Important to confirm</small>`:''}</th>${r.options.map(o=>{const cell=row[o.id];return html`<td><b>${cell.value===null?cell.status==='Conflict'?'Conflicting values':'Unknown':format(k,cell.value)}</b>${cell.configurations?.length ? html`<small>Reported · available ${k==='ram'?'memory':'storage'} options: ${cell.configurations.join(', ')} GB</small>` : ''}${cell.priceBasis ? html`<small>Confirmed offer: ${cell.priceBasis}</small>` : ''}${cell.alternatives?.length?html`<details><summary>Other retained offers</summary>${cell.alternatives.map(c=>html`<p>${money(c.value)} · ${c.basis} ${sourceButton(c.sourceId)}</p>`)}</details>`:''}${Number.isFinite(cell.value)&&r.mode==="live"&&cell.status!=='User-provided'&&cell.claims.length?html`<small>${cell.claims.some(c=>allowed.has(c.sourceId))?'Verified measurement':'Saved value · check the local model and market'}</small>`:""}${cell.status==='Unknown'?'':quality(cell)}
          ${cell.status==='Conflict'?html`<small>${cell.reason} Check the original passages.</small>`:''}${refs(cell)}</td>`;})}</tr>`;})}
      ${factorRows(r,s,factors,result,context)}
      ${reports.map(m=>html`<tr><th scope="row">${m.label}<small>Review result · unscored</small></th>
        ${r.options.map((o,i)=>html`<td>${reviewCell(m,i)}</td>`)}</tr>`)}
      ${tests.map(g=>html`<tr><th scope="row">${g[0].test}<small>Independent measurement · ${g[0].method||'See original method'}</small></th>
        ${r.options.map(o=>{const test=g.find(m=>m.optionId===o.id);return html`<td>${test?html`<b>${number(test.value)} ${test.unit}</b> ${sourceButton(test.sourceId)}`:'Unknown'}</td>`;})}</tr>`)}
    </tbody>`)}
    ${background.length?html`<tbody><tr class="factor-group"><th scope="rowgroup" colspan="${r.options.length+1}">Background only</th></tr>${background}</tbody>`:''}
    </table></div>${manufacturerDetails(r)}`;
}

function reviewAdvice(topic,items,context){
  const observations=items.filter(x=>x.kind==='Review observation').map(x=>x.quote).join(' ');
  if(!observations||!context.length)return '';
  if(topic==='Camera and video'&&/low[ -]light|stabili[sz]ation|selfie/i.test(observations))
    return html`<p>For a group selfie, check who fits at arm’s length. For indoor photos and walking videos, compare faces in dim light and camera shake in the same scene.</p>`;
  if(topic==='Display'&&/scroll/i.test(observations))
    return html`<p>Try the same feed on both screens at your usual power setting. If you spend more time reading than scrolling, check text clarity in daylight too.</p>`;
  if(topic==='Performance'){
    const tie=context.find(m=>m.topic==='export'&&m.values[0]===m.values[1]);
    if(tie)return html`<p>Both took ${number(tie.values[0])} seconds in the ${tie.label} test. ${tie.refs.map(sourceButton)}
      A reviewer’s impression of speed may not translate to shorter waits in your apps. Time a task you repeat often.</p>`;
  }
  return '';
}
function experiences(r) {
  const themes=experienceThemes(r);
  const context=reviewComparisons(r),runtime=context.filter(m=>m.topic==='endurance');
  const hasOwners=themes.some(t=>t.items.some(m=>m.kind==='Owner experience'));
  const sample=r.sources.filter(s=>s.category==='Sample experience');
  const byKind={'Owner experience':'Firsthand user experience','Independent test':'Reported measurement · conditions may differ','Review observation':'Professional review'};
  return html`<h2>Experiences by theme</h2>
    <p class="lede">A test describes one workload. A review or personal account describes one experience. Neither shows how common a problem is.</p>
    ${!themes.length&&!runtime.length?html`<p>No matching observations or firsthand accounts. Inspect Evidence or add your own notes.</p>`:''}
    ${!hasOwners&&context.length&&(themes.length||runtime.length)?html`<p>No checked firsthand owner account for either option. The observations below come from reviewers.</p>`:''}
    ${runtime.length?html`<section class="reportsection"><h3>How much battery headroom?</h3>
      ${runtime.map(m=>html`<p><b>${m.publisher}</b> · ${r.options.map((o,i)=>html`${o.name} ${duration(m.values[i])} ${sourceButton(m.refs[i])} `)}
        <small>${reviewLimit(m)}</small></p>`)}
      <p>${runtime.length>1?'Keep these results separate. ':''}Screen brightness, network and apps can change battery drain. For a day away from power, compare a test that resembles your routine with the time you usually need a top-up.</p></section>`:''}
    ${themes.map(({topic,tests,items})=>html`<section class="reportsection"><h3>${topic}</h3>
      ${reviewAdvice(topic,items,context)}
      ${tests.map(g=>html`<div class="panel"><b>Measured · ${g[0].test}</b>
        <p>${g.map(m=>html`<span>${r.options.find(o=>o.id===m.optionId)?.name} · ${number(m.value)} ${m.unit} ${sourceButton(m.sourceId)} </span>`)}</p>
        <small>${g[0].publisher||'Independent test'} · ${g[0].method||'See the original test conditions.'}</small></div>`)}
      <div class="cards">${r.options.map(o=>{
        const own=items.filter(x=>x.optionId===o.id),advice=disagreementAdvice(own);
        return html`<article class="panel"><h4>${o.name}</h4>
          ${advice?html`<p><b>Accounts differ.</b> ${advice}</p>`:''}
          ${Object.entries(byKind).map(([kind,label])=>{
            const subset=own.filter(x=>x.kind===kind);
            if(!subset.length)return kind==='Independent test'||kind==='Owner experience'&&!hasOwners&&context.length?'':html`<small>${kind==='Owner experience'?'No checked firsthand account.':'No qualitative review for this theme.'}</small>`;
            return html`<p class="eyebrow">${label}</p>${subset.map(f=>html`<p>“${plainEvidence(f.quote)}” ${f.refs.map(sourceButton)}${f.refs.length>1?html`<small>One observation repeated in ${f.refs.length} records.</small>`:''}</p>`)}`;
          })}</article>`;
      })}</div></section>`)}
    ${sample.map(s=>html`<p>${s.title} · ${s.excerpt} ${sourceButton(s.id)}</p>`)}${unmatchedSummary(r)}`;
}
function evidenceIndex(r,settings){
  const index=new Map(r.sources.map(src=>[src.id,{labels:new Set(),lines:new Map()}]));
  const add=(id,label,quote,scope)=>{
    const source=index.get(id);
    if(!source)return;
    source.labels.add(label);
    if(quote&&!source.lines.has(quote))source.lines.set(quote,{label,quote,scope});
  };
  for(const [k,row] of Object.entries(r.rows))for(const cell of Object.values(row)){
    for(const c of cell.claims)add(c.sourceId,metrics[k].label+(cell.status==='Conflict'?' (conflicting)':''),c.quote,cell.status+' · '+cell.reason);
    for(const c of cell.alternatives||[])add(c.sourceId,'Alternative offer',c.quote,c.basis+' · excluded from the chosen price');
    for(const c of cell.configurationClaims||[])add(c.sourceId,'Available configurations',c.quote,'Verify the configuration you can order.');
  }
  for(const g of verifiedTestGroups(r))for(const m of g)add(m.sourceId,m.test,m.quote,'Independent measurement · '+(m.method||'See the stated conditions.'));
  for(const f of decisionEvidence(r,settings))for(const m of f.records)
    add(m.sourceId,f.label,m.quote,[m.kind,f.status,m.basis||m.method].filter(Boolean).join(' · '));
  for(const {items} of experienceThemes(r))for(const m of items)for(const id of m.refs)
    add(id,m.topic,id===m.sourceId?m.quote:null,m.kind+' · individual observation');
  for(const n of reportNotes(r))add(n.sourceId,n.topic,n.quote,'Context only · excluded from scoring');
  return index;
}
const scopeNote={
  Official:'First-party specifications and terms. A published maximum does not predict typical use.',
  Marketplace:'Check stock, price, seller and condition again before purchase.',
  'Provided website':'The website was specified with the option. Confirm the exact offer and date.',
  'Independent review':'Separate the test conditions from the reviewer’s impressions.',
  'Benchmark database':'A test result describes its recorded configuration and workload.',
  Community:'A self-report cannot establish how often an issue occurs.',
  'User document':'Your own material. Its accuracy has not been independently checked.',
  'Sample listing':'Fictional example for demonstration only.',
  'Sample experience':'Fictional example for demonstration only.'
};
function evidence(r,s) {
  const index=evidenceIndex(r,s);
  const context=reviewComparisons(r);
  const userPanel=html`<details class="panel" ${!r.sources.length||Object.keys(s.userEvidence||{}).length?'open':''}><summary>Add your information</summary><p>Add a public link or notes for each option. These stay in this browser and are not independently verified. Original research and citations stay unchanged. Use What-if analysis or Your priorities to test assumptions.</p>${r.options.map(o=>html`<fieldset class="optionbox"><legend>${o.name}</legend><label>Public source link<input type="url" data-user="url" data-id="${o.id}" maxlength="1800" placeholder="https://" value="${s.userEvidence?.[o.id]?.url||''}"></label><label>Information you found<textarea data-user="notes" data-id="${o.id}" rows="3" maxlength="2400" placeholder="Exact model, configuration, price, availability or other details">${s.userEvidence?.[o.id]?.notes||''}</textarea></label><button type="button" class="quiet" data-user-save="${o.id}">Keep information with report</button><p class="fine" id="user-note-${o.id}" role="status">${s.userEvidence?.[o.id]?'User-provided · not verified':''}</p>${publicURL(s.userEvidence?.[o.id]?.url)?html`<a class="textlink" href="${publicURL(s.userEvidence[o.id].url)}" target="_blank" rel="noopener noreferrer">Open your source ↗</a>`:''}</fieldset>`)}</details>`;
  // Keep every original ID and excerpt. Put the evidence behind the
  // guidance before directory leads, duplicates and background reading.
  const priority=s=>context.some(m=>m.refs.includes(s.id))?2:index.get(s.id).labels.size?1:0;
  const records=r.sources.slice().sort((a,b)=>priority(b)-priority(a));
  const groups = [...new Set(records.map(s => s.category))];
  const leads=[...new Map((r.sourceDiagnostics||[]).filter(d=>d.candidateTitle&&publicURL(d.url)).map(d=>[d.optionId+'|'+d.url,d])).values()];
  const leadPanel=leads.length?html`<details class="panel"><summary>Search results needing identity confirmation</summary><p>These leads may help locate the right option. They have not passed source validation and cannot support facts or scores.</p><ul>${leads.map(d=>html`<li>${r.options.find(o=>o.id===d.optionId)?.name} · <a href="${publicURL(d.url)}" target="_blank" rel="noopener noreferrer">${d.candidateTitle}</a><small>${d.reason}</small></li>`)}</ul></details>`:'';
  return html`<h2>Sources and evidence.</h2><p class="lede">Inspect the excerpt, where it came from, and what it supports.</p>${userPanel}${leadPanel}${r.highlights?.some(id=>index.has(id))?html`<p>${['completed','cached'].includes(r.insightStatus?.state)?'AI-selected reading order':'Suggested reading order'} · ${r.highlights.filter(id=>index.has(id)).map(sourceButton)}</p>`:''}${!groups.length?html`<p class="empty">No exact-match sources were retained. Try a more specific name or add a reviewed document.</p>`:''}${groups.map(g=>html`<section class="reportsection"><h3>${g}</h3>${records.filter(s=>s.category===g).map(s=>{
 const contextual=officialDocumentDetails([s]);
 const support=index.get(s.id);
 const paired=context.filter(m=>m.refs.includes(s.id));
 const passages=[...new Set(paired.map(m=>m.quote))];
 if(passages.length)support.labels.add('Direct review comparison · unscored');
 const uses=[...support.lines.values()].filter(x=>s.excerpt.includes(x.quote)).map(x=>
   html`<li><b>${x.label}</b> · “${x.quote}”<small>${x.scope}</small></li>`);
 return html`<article class="source" id="source-${s.id}" tabindex="-1"><div class="sourcetitle"><span class="sourceid">${s.id.toUpperCase()}</span><h4>${plainEvidence(s.title).replace(/<\/?u>/gi,'')}</h4></div><p class="fine">${r.options.find(o=>o.id===s.optionId)?.name} · Retrieved ${prettyDate(s.retrieved)} · ${s.published?'Published '+s.published:'Publication date unknown'}${s.offerObservation?' · Offer checked '+prettyDate(s.offerObservation.retrieved):''}</p><p><b>${support.labels.size?'Used for':'Background only'}</b> ${[...support.labels].join(' · ')}</p>
    <p class="fine">${s.localIdentity?.contextOnly?'Related source only. Its scope does not establish a value for this option.':scopeNote[s.category]||'Confirm the model, terms and method in the original.'}</p>
    ${passages.length?html`<details><summary>Direct comparison passages (${passages.length})</summary>
      <p class="fine">The same review supports both options. Table headers and selected rows appear separately in the publisher’s column order.</p>
      ${passages.map(q=>html`<p><b>${paired.filter(m=>m.quote===q).map(m=>m.label).join(' and ')}</b></p>
        ${q.split('\n').map(line=>html`<p class="fine">“${line}”</p>`)}`)}</details>`:''}
    <details><summary>Original evidence</summary><blockquote>${s.excerpt}</blockquote></details>${contextual.length?html`<details><summary>Manufacturer configuration records (${contextual.length})</summary><ul class="findings">${contextual.map(d=>html`<li><b>${d.basis}</b> · “${d.quote}”</li>`)}</ul></details>`:''}${uses.length?html`<details><summary>Passages used (${uses.length})</summary><ul class="findings">${uses}</ul></details>`:html`<p class="fine">Context only. No scored measurement uses this excerpt.</p>`}${s.category==='User document'&&publicURL(s.providedURL)?html`<a class="textlink" href="${publicURL(s.providedURL)}" target="_blank" rel="noopener noreferrer">Open user-provided link (not verified) ↗</a>`:''}${publicURL(s.url)?html`<a class="textlink" href="${publicURL(s.url)}" target="_blank" rel="noopener noreferrer">Open original source ↗</a>`:''}</article>`;})}</section>`)}`;
}

function ratingFields(r,s,k) {
  const table=k==='personal'?s.ratings:s.customPriorities[k].ratings||{};
  return html`<p class="fine">Rate every option on this same goal: 1 falls short, 3 partly meets it, 5 meets it. Choose a supporting source or explicitly mark your own assessment.</p>
    ${r.options.map(o=>html`<fieldset class="optionbox"><legend>${o.name}</legend><label>Rating for ${criterionInfo(k,s).label}<select data-rating="value" data-priority="${k}" data-id="${o.id}"><option value="">Unrated</option>${[1,2,3,4,5].map(n=>html`<option value="${n}" ${table?.[o.id]?.value===n?'selected':''}>${n} / 5</option>`)}</select></label><label>Basis for rating<select data-rating="sourceId" data-priority="${k}" data-id="${o.id}"><option value="">Choose basis</option><option value="assumption" ${table?.[o.id]?.sourceId==='assumption'?'selected':''}>My assessment (not a researched fact)</option>${r.sources.filter(src=>src.optionId===o.id).map(src=>html`<option value="${src.id}" ${table?.[o.id]?.sourceId===src.id?'selected':''}>${src.id.toUpperCase()} · ${src.title}</option>`)}</select></label></fieldset>`)}`;
}
function priorityImpact(r,s,result){
  const active=result.groups.flatMap(g=>g.keys).sort((a,b)=>s.weights[b]-s.weights[a]);
  if(!active.length)return html`<p class="fine">Choose at least one priority. Strict limits still apply.</p>`;
  const label=k=>criterionInfo(k,s).label;
  const top=active.filter(k=>s.weights[k]===s.weights[active[0]]);
  const changes=r.decisionPlan?.factors?.filter?.(f=>active.includes(f.key)&&label(f.key)===f.label&&s.weights[f.key]!==f.weight)||[];
  return html`<p class="fine"><b>Most important now</b> · ${top.map(label).join(', ')} (${s.weights[top[0]]}/5).
    ${changes.length?'Changed from the starting priorities · '+changes.map(f=>f.label+' '+f.weight+' → '+s.weights[f.key]).join(', ')+'.':''}
    ${result.criticalMissing.length?'A ranking needs evidence or an assessment for '+result.criticalMissing.map(label).join(', ')+'.':'Related measures share one group weight.'}</p>`;
}
function priorityUse(k,s,result,readings){
  if(!s.weights[k])return 'Excluded from fit. Strict requirements still apply.';
  const reading=readings.find(f=>f.key===k);
  return reading?factorUse(reading,s,result):'Your own assessment on a scale of 1 to 5, with a source or marked assumption.';
}
function priorities(r,s) {
  const keys=priorityList(r,s),label=k=>criterionInfo(k,s).label,result=score(r,s),readings=decisionEvidence(r,s);
  const control=k=>{
    const info=criterionInfo(k,s),custom=s.customPriorities?.[k],w=s.weights[k]||0;
    const factor=!custom?.manual&&Array.isArray(r.decisionPlan?.factors)&&r.decisionPlan.factors.find(f=>f?.key===k&&f.label===info.label);
    return html`<div class="control"><label for="weight-${k}">${info.label} <output id="out-${k}">${w}</output></label><input id="weight-${k}" type="range" min="0" max="5" step="1" value="${w}" data-weight="${k}">
      ${custom?html`<small data-priority-use="${k}">${priorityUse(k,s,result,readings)}</small>`:html`<small>${info.basis}</small>`}
      ${needsBasis(r,k,s)?html`<label class="check"><input type="checkbox" data-match="${k}" ${s.comparable[k]?'checked':''}> I checked that the basis matches for every option.</label>`:''}
      ${k==='performance'||k==='batteryTest'?html`<small>${performanceCriterion(r,k==='batteryTest'?'battery':undefined)?.label||'No verified matching test for this priority.'}</small>`:''}
      ${k==='total'?html`<small>Set and confirm the cost assumptions in What-if analysis. This replaces component costs.</small>`:''}
      ${k==='personal'||custom?html`<details ${custom&&!factor?'open':''}><summary>Rate each option</summary>${custom&&factor?.kind==='measurable'?html`<p class="fine">Entering a rating replaces any matched measurement for this priority. Clear all ratings and their sources to return to the measurement.</p>`:''}${ratingFields(r,s,k)}</details>`:''}
      ${custom?html`<button type="button" class="quiet" data-remove-priority="${k}">Remove ${custom.label}</button>`:''}
    </div>`;
  };
  const limitKeys=[...new Set([...Object.keys(r.rows),...keys])].filter(k=>criterionInfo(k,s));
  return html`<div class="reportcols"><section><h2>Your priorities.</h2>${r.decisionPlan?.summary?html`<p>${r.decisionPlan.summary}</p>`:''}${(Array.isArray(r.decisionPlan?.checks)?r.decisionPlan.checks.filter(Boolean):[]).map(c=>html`<p class="fine">${c.label} · ${c.evidence}</p>`)}<p class="lede">Set importance from zero to five. Zero removes a measurement from the estimate. Four or five means missing evidence can block a recommendation.</p><div id="priority-impact" aria-live="polite">${priorityImpact(r,s,result)}</div>
    ${Object.keys(groups).filter(g=>keys.some(k=>criterionGroup(k,s)===g)).map(g=>html`<section class="reportsection"><h3>${groups[g]}</h3><small>One group weight, even when several measurements are selected.</small>${keys.filter(k=>criterionGroup(k,s)===g).map(control)}</section>`)}
    <details class="method" open><summary>Add a personal priority</summary><label>What should matter?<input id="new-priority" maxlength="80" placeholder="e.g. Ease of use"></label><label>Group related to<select id="new-group">${Object.entries(groups).map(([id,name])=>html`<option value="${id}" ${id==='personal'?'selected':''}>${name}</option>`)}</select></label><button type="button" class="quiet" id="add-priority">＋ Add priority</button><p id="priority-message" class="fine" role="status"></p></details>
    <h3>Strict requirements</h3><p>These are pass/fail limits, separate from importance weights. Unknown requirements must be checked before recommending an option.</p>
    ${r.researchInstructions?html`<p class="fine">Research instructions · ${r.researchInstructions}</p>`:''}<p>${r.requirements||'No written deal-breaker entered.'}</p>${r.requirements?r.options.map(o=>html`<label>${o.name}<select data-check="${o.id}"><option value="">Unconfirmed</option><option value="yes" ${s.checks[o.id]===true?'selected':''}>Meets the requirement</option><option value="no" ${s.checks[o.id]===false?'selected':''}>Does not meet it</option></select></label>`):''}
    <details class="method"><summary>Set exact minimum or maximum requirements</summary><p>Leave a limit empty to remove it. These limits apply even if the related preference has an importance of zero.</p>${limitKeys.map(k=>html`<div class="control"><label>${label(k)} · rule<select data-limit="operator" data-key="${k}"><option value="min" ${s.limits[k]?.operator==='min'?'selected':''}>At least</option><option value="max" ${s.limits[k]?.operator==='max'?'selected':''}>At most</option></select></label><label>${label(k)} · limit (${criterionInfo(k,s).unit||performanceCriterion(r)?.unit||'test units'})<input type="number" min="0" max="100000000" step="any" data-limit="value" data-key="${k}" placeholder="No requirement" value="${s.limits[k]?.value??''}"></label></div>`)}</details>
    <p class="fine">Budget is a separate strict limit in What-if analysis.</p>
    </section><aside aria-live="polite"><div id="results">${ranking(r,s,result)}</div></aside></div>`;
}
function scenarioRanking(r,s,result=score(r,s)){
  if(r.highStakes||r.mode!=='live'||r.decisionPlan?.situation!=='buy'||!r.rows.price||!s.weights.price||
    result.ranked.some(o=>o.state!=='Eligible')||r.options.some(o=>Number.isFinite(r.rows.price[o.id]?.value))||
    !reviewComparisons(r).length)return ranking(r,s,result);
  const view=scenario(r,s);
  if(view.text)return ranking(r,s,result);
  const lines=[{text:view.complete?'The totals use unconfirmed terms. Verify storage, condition and purchase requirements before comparing them.':
    'To compare monthly averages, enter both purchase prices. Use the same configuration and include any required adapter, taxes and fees once.',refs:[]}];
  if(r.options.length===2)lines.push({text:'Each extra $1 per month changes the cost gap by '+money(s.months)+' over '+s.months+' months. Leave a missing purchase price blank.',refs:[]});
  return ranking(r,s,result,{title:'What would you pay over '+s.months+' months?',lines,
    next:'Compare the checkout totals, then change the ownership period. Watch how the monthly difference changes.'});
}
function whatif(r,s) {
  const k=priceKey(r.profile),mixed=mixedDecision(r).combinedCosts;
  const field=(o,group,label,placeholder='Enter amount')=>html`<label>${label}<input type="number" min="0" max="10000000" step=".01" data-group="${group}" data-id="${o.id}" value="${s[group]?.[o.id]??''}" placeholder="${placeholder}"></label>`;
  const base=(o,row)=>Number.isFinite(r.rows[row]?.[o.id]?.value)?money(r.rows[row][o.id].value)+(r.rows[row][o.id].status==='User-provided'?' from your notes':r.mode==='demo'?' example':' researched'):'Unknown';
  const mixedFields=o=>html`<p class="fine">Use comparable costs for the same use. Enter zero only for a charge that does not apply. Do not include a per-trip expense again in monthly costs.</p>
      ${field(o,'scenarioUpfront','One-time cost (USD)',base(o,'upfront')==='Unknown'?base(o,'price'):base(o,'upfront'))}
      ${field(o,'scenarioMonthly','Monthly cost (USD)',base(o,'monthly'))}
      ${r.profile==='transport'?field(o,'scenarioPerTrip','Cost per trip (USD)',base(o,'trip')):''}`;
  return html`<div class="reportcols"><section><h2>What if things change?</h2><p class="lede">Try your own assumptions. The original source values stay visible in Comparison.</p>${['keep','upgrade'].includes(r.decisionPlan?.situation)?html`<p>For the option you already own, enter only future costs, such as a repair. For its replacement, enter the price after any confirmed trade-in. Leave the original purchase out.</p>`:''}
    <label>Time horizon (months)<input type="number" data-setting="months" min="1" max="120" step="1" value="${s.months}"></label><label>Maximum ${mixed?'total cost':metrics[k].label.toLowerCase()} (USD)<input type="number" data-setting="budget" min="0" max="10000000" step=".01" placeholder="No limit" value="${s.budget??''}"></label>
    ${mixed&&r.profile==='transport'?html`<label>Trips per month (same type of trip for both options)<input type="number" data-setting="tripsPerMonth" min="0" max="10000" step="any" value="${s.tripsPerMonth??''}" placeholder="Unknown"></label>`:''}
    ${r.options.map(o=>html`<fieldset class="optionbox"><legend>${o.name}</legend>${mixed?mixedFields(o):html`<label>Hypothetical ${metrics[k].label.toLowerCase()} (USD)<input type="number" data-group="assumedPrices" data-id="${o.id}" min="0" max="10000000" step=".01" placeholder="Use researched price" value="${s.assumedPrices?.[o.id]??''}"></label>${r.profile==='laptop'?html`<label>Assumed RAM in this offer (GB)<input type="number" min="1" max="512" step="1" data-hardware="ram" data-id="${o.id}" value="${s.scenarioHardware?.[o.id]?.ram??''}" placeholder="Unknown"></label><label>Assumed SSD in this offer (GB)<input type="number" min="1" max="16000" step="1" data-hardware="ssd" data-id="${o.id}" value="${s.scenarioHardware?.[o.id]?.ssd??''}" placeholder="Unknown"></label><label class="check"><input type="checkbox" data-hardware-check="${o.id}" ${s.scenarioHardwareConfirmed?.[o.id]?'checked':''}> I checked that these sizes and the hypothetical price refer to the same available offer. User assumption, not verified research.</label>`:''}<label>Change to ${metrics[k].label.toLowerCase()} (USD)<input type="number" data-group="adjustments" data-id="${o.id}" min="-1000000" max="1000000" step=".01" value="${s.adjustments[o.id]||0}"></label>${['rent','monthly'].includes(k)&&Object.hasOwn(r.rows,'upfront')&&!Number.isFinite(r.rows.upfront[o.id]?.value)?field(o,'scenarioUpfront','Assumed base one-time cost (USD; zero if none)','Unknown'):''}${!['rent','monthly'].includes(k)&&Object.hasOwn(r.rows,'monthly')&&!Number.isFinite(r.rows.monthly[o.id]?.value)?field(o,'scenarioMonthly','Assumed base monthly cost (USD; zero if none)','Unknown'):''}<label>Additional monthly costs (USD)<input type="number" min="0" max="100000" step=".01" data-group="extraMonthly" data-id="${o.id}" value="${s.extraMonthly[o.id]||0}"></label><label>Additional one-time costs (USD)<input type="number" min="0" max="1000000" step=".01" data-group="extraUpfront" data-id="${o.id}" value="${s.extraUpfront[o.id]||0}"></label>`}</fieldset>`)}
    ${mixed?'':html`<label class="check"><input type="checkbox" data-match="${k}" ${s.comparable[k]?'checked':''}> ${r.profile==='housing'?'I checked the same room type, occupancy, fees and lease dates.':r.profile==='service'?'I checked the same plan coverage and billing period.':'I checked equivalent offers and purchase terms.'}</label>`}
    <label class="check"><input type="checkbox" data-totals="true" ${s.compareTotals?'checked':''}> I checked every option. Use complete totals in my score.</label><small>Leave unchecked to explore totals without scoring them. Total cost replaces overlapping price measures. Change the time horizon to compare one-time and recurring costs.</small><br><button class="quiet" id="reset">Reset scenario</button></section><aside><div id="costs" aria-live="polite">${costs(r,s)}${valueNote(r,s)}</div><div id="results" aria-live="polite">${scenarioRanking(r,s)}</div></aside></div>`;
}

function costs(r, s) {
  const view=scenario(r,s);
  const ranked=score(r,s).ranked;
  const mixed=mixedDecision(r).combinedCosts,key=mixed?'total':priceKey(r.profile);
  return html`<div class="panel costpanel"><p class="eyebrow">Estimated cost · ${s.months} months</p>
    ${r.options.map((o,i)=>{
      const c=view.totals[i];
      return html`<div><span>${o.name}${c?.omitted?.length?html`<small>Subtotal · missing ${c.omitted.join(', ')}</small>`:''}</span>
        <strong>${c?money(c.total):'Unknown'}</strong></div>
        ${c&&!c.omitted?.length?html`<p class="fine">${money(c.total/c.months)} per month on average${c.components?' · '+money(c.components.upfront)+' upfront and '+money(c.components.monthly)+' fixed per month'+
          (r.profile==='transport'?' plus '+money(c.components.perTrip)+' per trip':''):''}</p>`:''}`;
    })}
    ${view.text?html`<p><b>${view.text}</b> ${view.refs.map(sourceButton)}</p>`:view.complete&&!view.compatible?
      html`<p>Terms or configurations are unmatched. A price advantage has been withheld.</p>`:''}
    ${view.commitment?html`<p>${view.commitment} ${view.termRefs.map(sourceButton)}</p>`:''}
    ${Number.isFinite(s.budget)?html`<p>Budget · ${money(s.budget)} ${mixed?'total':metrics[key].label}</p>
      ${ranked.map(x=>{
        const issue=x.issues.find(i=>i.label==='Budget');
        const amount=valueFor(r,s,key,x.id),diff=s.budget-amount;
        return html`<p>${x.name} · ${issue?.state||'Within budget'}${Number.isFinite(amount)&&issue?.state!=='Budget unknown'?' · '+money(Math.abs(diff))+(diff<0?' over':' left'):''}</p>`;
      })}`:''}
    <p class="fine">${view.assumed?'Includes your inputs or a sample scenario. ':''}A monthly average spreads the upfront cost across the period. Deposits and unspecified costs are excluded. Add nonrefundable fees separately. A subtotal with missing base costs cannot be scored.</p>
    </div>`;
}
export function renderReport(r, s, tab, base, go, refresh) {
  if (!Object.hasOwn(tabs, tab)) tab = 'overview';
  identity(r.title);
  const views = {
    overview,
    comparison,
    experiences,
    evidence,
    priorities,
    whatif
  };
  mount(main,
    html`<div class="wrap page report"><p class="eyebrow"><i></i> ${r.archived?'Saved evidence · no live updates':r.mode==='demo'?'Sample report · fictional data':r.mode==='documents'?'Reviewed document report':'Decision report'}</p><div class="reporthead"><h1>${r.title}</h1><button class="button primary" id="save">Save report</button></div><div class="meta">${prettyDate(r.date)} <span>·</span> ${r.options.length} options <span>·</span> ${r.profile}</div>${r.highStakes?html`<p class="notice">This decision can have serious consequences. Review the evidence with a qualified professional.</p>`:''}<nav class="tabs" aria-label="Report sections">${Object.entries(tabs).map(([key,label])=>html`<a href="#${base}/${key}" aria-current="${key===tab?'page':'false'}">${label}</a>`)}</nav><div id="reportbody">${views[tab](r,s)}</div><p id="save-status" role="status"></p>${r.mode!=='demo'&&document.querySelector('meta[name="df-private"]')?.content==='connected'?html`<button class="textlink" id="refresh" >Refresh research…</button>`:''}</div>`
    );

  function update() {
    const result=score(r,s);
    const results = main.querySelector('#results');
    if (results) mount(results,tab==='whatif'?scenarioRanking(r,s,result):ranking(r,s,result));
    const impact=main.querySelector('#priority-impact');
    if(impact){
      mount(impact,priorityImpact(r,s,result));
      const readings=decisionEvidence(r,s);
      for(const note of main.querySelectorAll('[data-priority-use]'))
        note.textContent=priorityUse(note.dataset.priorityUse,s,result,readings);
    }
    const panel = main.querySelector('#costs');
    if (panel) mount(panel, html`${costs(r,s)}${valueNote(r,s,result)}`);
    main.querySelector('#save-status').textContent = 'Changes apply to this open report. Save to keep them.';
  }
  main.querySelector('#reportbody').oninput = e => {
    const el = e.target,
      d = el.dataset;
    if (d.weight) {
      s.weights[d.weight] = Number(el.value);
      main.querySelector('#out-' + d.weight).value = el.value;
    } else if (d.totals) {
      s.compareTotals = el.checked;
      if(el.checked&&!s.weights.total)s.weights.total=3;
      else if(!el.checked&&!mixedDecision(r).combinedCosts)s.weights.total=0;
    } else if (d.rating) {
      const p=d.priority||'personal';
      const target=p==='personal'?(s.ratings??={}):(s.customPriorities[p].ratings??={});
      target[d.id]??={};
      target[d.id][d.rating]=d.rating==='value'?(el.value?Number(el.value):null):el.value;
    } else if(d.hardware){
      if(!el.validity.valid)return;
      s.scenarioHardware[d.id]??={};
      if(el.value==='')delete s.scenarioHardware[d.id][d.hardware];else s.scenarioHardware[d.id][d.hardware]=Number(el.value);
      s.scenarioHardwareConfirmed[d.id]=false;
      main.querySelector('[data-hardware-check="'+d.id+'"]').checked=false;
    } else if(d.hardwareCheck){s.scenarioHardwareConfirmed[d.hardwareCheck]=el.checked;}
    else if (d.limit) {
      const key=d.key;
      if(d.limit==='value'){
        if(!el.validity.valid)return;
        if(el.value==='')delete s.limits[key];
        else s.limits[key]={operator:main.querySelector('[data-limit=operator][data-key="'+key+'"]').value,value:Number(el.value)};
      }else if(s.limits[key])s.limits[key].operator=el.value;
    } else if (d.match) {s.comparable[d.match]=el.checked;if(d.match===priceKey(r.profile))s.scenarioPriceConfirmed=el.checked;}
    else if (d.check) {
      if (!el.value) delete s.checks[d.check];
      else s.checks[d.check] = el.value === 'yes';
    } else if (d.setting || d.group) {
      if (!el.validity.valid || (!el.value && d.setting === 'months')) return;
      const val = Number(el.value);
      if(d.group==='assumedPrices'){
        s.scenarioHardwareConfirmed[d.id]=false;
        const confirm=main.querySelector('[data-hardware-check="'+d.id+'"]');if(confirm)confirm.checked=false;
      }
      if(d.group==='assumedPrices'||d.group==='adjustments'){
        const match=main.querySelector('[data-match="'+priceKey(r.profile)+'"]');
        if(s.comparable[priceKey(r.profile)]&&!s.scenarioPriceConfirmed){
          s.comparable[priceKey(r.profile)]=false;if(match)match.checked=false;
        }
      }
      if (d.group) {
        s[d.group] ??= {};
        if (el.value==='') delete s[d.group][d.id];
        else s[d.group][d.id]=val;
      }
      else s[d.setting] = el.value === '' ? null : val;
    } else return;
    update();
  };
  main.querySelector('#save').onclick = () => {
    try {
      save(r, s);
      main.querySelector('#save-status').textContent = 'Saved to your library in this browser.';
      announce('Report saved.');
    } catch (e) {
      main.querySelector('#save-status').textContent = e.message;
    }
  };
  const reset = main.querySelector('#reset');
  if (reset) reset.onclick = () => {
    const defaults = defaultSettings(r);
    for (const key of ['months', 'assumedPrices', 'adjustments', 'extraMonthly', 'extraUpfront', 'budget','scenarioMonthly','scenarioUpfront','scenarioPerTrip','tripsPerMonth','scenarioPriceConfirmed','scenarioHardware','scenarioHardwareConfirmed']) s[key] = defaults[key];
    s.comparable[priceKey(r.profile)]=defaults.comparable[priceKey(r.profile)]||false;
    s.compareTotals=false;
    s.weights.total=defaults.weights.total||0;
    renderReport(r, s, tab, base, go, refresh);
    main.querySelector('#reset').focus();
    announce('Scenario reset.');
  };
  const button = main.querySelector('#refresh');
  if (button) button.onclick = () => refresh(r);
  main.querySelector('#reportbody').onclick = e => {
    const btn=e.target.closest('[data-source]');
    if(btn){go('evidence',btn.dataset.source);return;}
    const section=e.target.closest('[data-section]');if(section){go(section.dataset.section);return;}
    const userButton=e.target.closest('[data-user-save]');
    if(userButton){
      const id=userButton.dataset.userSave,field=k=>main.querySelector('[data-user="'+k+'"][data-id="'+id+'"]');
      const raw=field('url').value.trim(),url=raw?publicURL(raw):'',notes=field('notes').value.trim().slice(0,2400),msg=main.querySelector('#user-note-'+id);
      if(raw&&(!url||new URL(url).search)){msg.textContent='Use a public HTTPS link without private query details.';return;}
      if(!url&&!notes)delete s.userEvidence[id];else s.userEvidence[id]={url,notes};
      renderReport(r,s,tab,base,go,refresh);main.querySelector('#user-note-'+id).textContent=url||notes?'User-provided · not verified. Save report to keep it.':'Information cleared.';update();return;
    }
    if(e.target.closest('#add-priority')){
      const key=addPriority(s,main.querySelector('#new-priority').value,main.querySelector('#new-group').value);
      if(!key){main.querySelector('#priority-message').textContent='Enter a unique priority (up to 80 characters; eight custom priorities maximum).';return;}
      renderReport(r,s,tab,base,go,refresh);main.querySelector('#weight-'+key)?.focus();update();announce('Priority added.');
    }
    const remove=e.target.closest('[data-remove-priority]');
    if(remove&&removePriority(s,remove.dataset.removePriority)){
      renderReport(r,s,tab,base,go,refresh);main.querySelector('#new-priority')?.focus();update();announce('Priority removed.');
    }
  };
}
