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
  costEstimate,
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

function tradeoffs(r, s) {
  return r.options.map(o => {
    const shared = Object.keys(r.rows).filter(k => metrics[k].direction && r.options.every(x => r.rows[k][x.id]
      .value !== null) && matchingBasis(r,s,k));
    shared.sort((a,b)=>(s.weights[b]||0)-(s.weights[a]||0));
    const notes = shared.flatMap(k => {
      const v = r.rows[k][o.id].value,
        others = r.options.filter(x => x !== o).map(x => r.rows[k][x.id].value);
      const better = others.every(n => (v - n) * metrics[k].direction > 0),
        worse = others.every(n => (v - n) * metrics[k].direction < 0);
      if ((!better && !worse) || !meaningfulDifference(k,[v,...others])) return [];
      return [
        html`<li><b>${better?'Strength':'Trade-off'}</b> · ${metrics[k].label} is ${format(k,v)}, ${v<Math.min(...others)?'lower':'higher'} than the other option${others.length>1?'s':''}. ${r.options.map(x=>refs(r.rows[k][x.id]))}</li>`
      ];
    });
    return html`<article class="panel"><h3>${o.name}</h3>${notes.length?html`<ul class="findings">${notes.slice(0,4)}</ul>`:html`<p>Comparable measurements are still missing.</p>`}</article>`;
  });
}

function ranking(r, s) {
  const result=score(r,s),label=k=>criterionInfo(k,s)?.label||k;
  return html`<div class="verdict"><p class="eyebrow">Personal fit estimate</p><h2>${result.title}</h2><p>${result.reason}</p>
    ${result.assumed?html`<p class="fine">Includes your assessments or cost assumptions, not new researched facts.</p>`:''}
    <div class="scorelist">${result.ranked.map(x=>html`<div><div><b>${x.name}</b><span>${x.state==='Eligible'?'':x.state+' · '}${x.score===null?'Unscored':number(Math.round(x.score))+' / 100'}</span></div>${x.score===null?'':html`<meter min="0" max="100" value="${x.score}" aria-label="${x.name} fit estimate"></meter>`}${x.issues.map(issue=>html`<small>${issue.label}: ${issue.detail}</small>`)}</div>`)}</div>
    <details class="method"><summary>Why this result?</summary><p class="fine">Shared evidence or confirmed assumptions cover ${Math.round(result.coverage*100)}% of selected group weight. ${result.missing.length?'Missing or unmatched: '+result.missing.map(label).join(', ')+'.':''}</p>
    <p>Related measurements share one weight per group (its highest importance). Minor gaps count as equal. A comparable measure gives 100 to the best value; other values lose points in proportion to the gap. Group fit is the weighted average of its measures. A strict limit can rule out an option regardless of its fit.</p>
    ${result.groups.map(g=>html`<p><b>${g.label}</b> · importance ${g.weight}/5<br><small>${g.keys.map(label).join(', ')} · ${Math.round(g.coverage*100)}% evidence coverage</small>${g.id==='cost'&&g.keys.includes('total')?html`<small>Horizon total replaces its component costs.</small>`:''}</p>`)}
    ${(r.highStakes?[]:result.ranked.filter(x=>x.state==='Eligible')).map(x=>html`<div><b>${x.name}</b>${x.parts.length?html`<ul class="findings">${x.parts.map(p=>html`<li>${groups[p.group]}: ${number(p.fit)}/100 on available evidence.${p.measurements.some(m=>m.withinThreshold)?' Small differences treated as equal.':''}<small>${p.measurements.map(m=>html`<span>${m.basis?(m.key==='ram'?'Offered memory':'Offered storage'):label(m.key)} ${number(m.value)} ${m.key==='performance'?performanceCriterion(r)?.unit:criterionInfo(m.key,s)?.unit} ${m.sourceIds.map(sourceButton)} </span>`)}</small></li>`)}</ul>`:html`<p class="fine">No weighted comparable evidence.</p>`}</div>`)}
    <p class="fine">Scores describe fit for selected priorities, not objective quality. Missing evidence is never scored as zero; rankings are withheld when a key priority is missing or the missing evidence could change the leader.</p></details></div>`;
}

function valueNote(r,s) {
  const value = practicalValue(r,s,s.weights.total>0||mixedDecision(r).combinedCosts?'total':priceKey(r.profile),valueFor);
  return value ? html`<section class="panel"><h3>Value for your use</h3><p>${value.text} ${value.refs.map(sourceButton)}</p></section>` : '';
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
import {experienceTopic,replayFindings} from '../lib/observations.js';
const operatorView=()=>globalThis.document?.querySelector('meta[name="df-operator"]')?.content==='yes';
function experienceGroups(r){
  const groups=new Map();
  for(const f of replayFindings(r.sources)){
    const topic=experienceTopic(f.quote);
    const key=[f.optionId,f.kind,topic,f.quote.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()].join('|');
    if(!groups.has(key))groups.set(key,{...f,topic,refs:[]});
    const group=groups.get(key);
    if(!group.refs.includes(f.sourceId))group.refs.push(f.sourceId);
  }
  return [...groups.values()];
}
function findingText(f){
  return html`<b>${f.topic}</b> · ${plainEvidence(f.quote)} ${sourceButton(f.sourceId)}${f.refs.length>1?html`<small> Other sources discussing this topic ${f.refs.slice(1).map(sourceButton)}</small>`:''}`;
}
function researchFindings(r) {
  const findings = experienceGroups(r);
  const tests = r.pairedTests || [];
  const unmatched=unmatchedTests(r);
  const notes=reportNotes(r);
  if (!findings.length && !tests.length && !unmatched.length && !notes.length) return '';
  const selected = r.options.flatMap(o=>['Independent test','Review observation','Owner experience'].flatMap(kind=>
    findings.filter(f=>f.optionId===o.id && f.kind===kind).slice(0,1)));
  return html`<section><h2 class="subhead">Findings from sources</h2>
    ${tests.map(group=>html`<p><b>${group[0].test}</b> · ${group.map(m=>html`<span>${r.options.find(o=>o.id===m.optionId)?.name}: ${m.value} ${m.unit} ${sourceButton(m.sourceId)} </span>`)}</p>`)}
    ${unmatchedSummary(r)}
    ${notes.length?html`<p class="fine">Reported details are excluded from scores. Check the exact terms before using a price.</p>${r.options.map(o=>html`<h3>${o.name}</h3>${notes.filter(n=>n.optionId===o.id).map(sourceNote)}`)}`:''}
    <ul class="findings">${selected.map(f=>html`<li><b>${r.options.find(o=>o.id===f.optionId)?.name}</b> · ${f.kind}. ${findingText(f)}</li>`)}</ul></section>`;
}
function practicalInsights(r,s) {
  if (!r.insightStatus || r.highStakes) return '';
  const selected=selectInsights(insightCandidates(r,{...r.insightInterests,priorityKeys:Object.keys(s.weights).filter(k=>s.weights[k]>3)},s),r.insightSelection,s.weights);
  if(!selected.length) return '';
  return html`<section><h2 class="subhead">Practical insights</h2><p class="fine">${['completed','cached'].includes(r.insightStatus.state)?'AI-selected · checked evidence':'Generated from checked evidence'}</p><div class="cards">${selected.map(c=>html`<article class="panel"><p>${plainEvidence(c.text)} ${c.sourceIds.map(sourceButton)}</p><small>${c.limitation}</small></article>`)}</div></section>`;
}
function stageUsage(report) {
  if (report.replay && report.tavilyCredits === 0 && report.workersAICalls === 0)
    return html`<p class="fine">${report.recordedReplay?'Rebuilt with saved evidence and recorded AI responses':'Rebuilt from cached evidence'} · 0 Tavily credits · 0 live Workers AI calls, including readiness.</p>`;
  if (!report.stages?.length) return '';
  return html`<details class="preferences"><summary>Credits used by stage</summary><ul>${report.stages.map(x=>html`<li>${x.optionId?report.options.find(o=>o.id===x.optionId)?.name+' · ':''}${x.stage} · ${x.tavilyCredits??'unknown'} Tavily credits${x.workersAICalls!==undefined?' · '+x.workersAICalls+' Workers AI calls':''}${Number.isFinite(x.neurons)?' · '+number(x.neurons)+' Neurons':''} ${x.status?'('+x.status+')':''}</li>`)}</ul></details>`;
}
function researchQuality(r) {
  if(r.mode!=='live')return '';
  const cells=Object.values(r.rows).flatMap(row=>Object.values(row));
  const verified=cells.filter(c=>Number.isFinite(c.value)&&c.status!=='User-provided').length;
  const manual=cells.filter(c=>Number.isFinite(c.value)&&c.status==='User-provided').length;
  if(!operatorView())return html`<p class="fine">${verified} of ${cells.length} values verified. Reported details are shown separately.</p>`;
  const rejected=r.analysisStatus?.rejected??Math.max(0,(r.analysisStatus?.proposed||0)-(r.analysisStatus?.accepted||0));
  const dropped=r.sourceDiagnostics?.filter(x=>x.status==='rejected').length||0;
  return html`<p class="fine" role="status"><b>${verified===cells.length?'Comparison evidence complete':'Partial comparison evidence'}</b> · ${verified}/${cells.length} verified values · ${cells.length-verified-manual} unknown or conflicting${manual?' · '+manual+' user-provided':''}.</p><details class="method"><summary>Research diagnostics</summary><p>${rejected} rejected AI facts · ${dropped} rejected page matches. ${plainEvidence(r.analysisStatus?.reason||'')}</p></details>`;
}
function compatibilityNote(r){
  if(!r.insightInterests?.compatibility&&!/\b(?:compatib\w*|software support|coding|programming|operating system)\b/i.test(r.context||''))return '';
  const facts=compatibilityEvidence(r);
  const options=officialDocumentDetails(r.sources||[]).filter(d=>d.key==='os');
  return html`<section class="panel"><h3>Software and operating-system compatibility</h3>${options.map(d=>html`<p><b>${r.options.find(o=>o.id===d.optionId)?.name}</b> · Available systems: ${d.names.join('; ')}. ${sourceButton(d.sourceId)}<small>Manufacturer options; installed software has not been confirmed.</small></p>`)}${facts.map(x=>html`<p><b>${r.options.find(o=>o.id===x.optionId)?.name}</b> · ${compatibilitySummary(x)} ${sourceButton(x.sourceId)}<small>${x.limitation}</small></p>`)}<p class="fine">No app-specific compatibility or license is assumed. Check your required apps and confirm the shared goal in Your priorities.</p></section>`;
}
function nextSteps(r,s){
  if(r.mode==='demo')return '';
  const result=score(r,s),steps=[];
  for(const x of result.ranked){
    const option=r.options.find(o=>o.id===x.id);
    const missing=Object.entries(r.rows).filter(([k,row])=>row[x.id]?.value==null&&(s.weights[k]>=4||s.limits[k])).map(([k])=>metrics[k].label.toLowerCase());
    if(missing.length)steps.push(html`<li><b>${option.name}:</b> Find ${missing.join(', ')} ${r.profile==="housing"?"in a lease quote or route estimate":r.profile==="transport"?"using quotes for your route and travel dates":"from a matching listing or provider"}.</li>`);
  }
  const price=priceKey(r.profile);
  if(r.options.some(o=>r.rows[price]?.[o.id]?.value==null)){
    const limits=['ram','ssd'].filter(k=>s.limits[k]?.operator==='min').map(k=>s.limits[k].value+' GB '+(k==='ram'?'RAM':'SSD'));
    if(r.profile==='housing')steps.push(html`<li>Ask the property for a dated quote for the same lease dates and room type. Confirm whether rent is per person or for the whole unit, then check required fees and availability.</li>`);
    else if(r.profile==='transport')steps.push(html`<li>Get a one-way fare for the route and departure time you plan to use. For a car, check the purchase price, insurance and running costs. Try your trip count and time horizon in What-if analysis.</li>`);
    else if(r.profile==='service')steps.push(html`<li>Check the provider’s price for your location and plan tier, including setup fees, contract length and the rate after any discount ends.</li>`);
    else steps.push(html`<li>Check an in-stock offer${limits.length?' with '+limits.join(' and '):''}${Number.isFinite(s.budget)?' within your '+money(s.budget)+' limit':''}. Record the exact configuration, condition, total price and terms. Enter confirmed details as assumptions in What-if analysis if needed.</li>`);
  }
  if(purchaseProfiles.has(r.profile)&&result.missing.includes('performance'))steps.push(html`<li>Find the same benchmark and version for both options, with equivalent test methods. Do not compare results from different tests.</li>`);
  if(result.missing.includes('batteryTest'))steps.push(html`<li>Check independent battery tests using the same workload and display brightness.</li>`);
  if(result.missing.some(k=>criterionGroup(k,s)==='compatibility'))steps.push(html`<li>Check required apps, operating systems and licenses; record your assessment in Your priorities.</li>`);
  if(!steps.length&&!result.ranked.some(x=>x.issues.length))return '';
  return html`<section class="panel"><h3>What to check before deciding</h3><ul class="findings">${steps}${result.ranked.some(x=>x.issues.length)?html`<li>Review the budget and strict requirements. An unknown or unconfirmed requirement is not a pass.</li>`:''}</ul><button type="button" class="quiet" data-section="evidence">Add source or information</button> <button type="button" class="quiet" data-section="whatif">Try your own costs</button></section>`;
}
function overview(r, s) {
  return html`<section class="overviewgrid">${ranking(r,s)}<aside class="panel record"><p class="eyebrow">Research record</p><div><strong>${r.sources.length}</strong><span>Sources retained</span></div><div><strong>${r.options.length}</strong><span>Options compared</span></div><div><b>${prettyDate(r.date)}</b><span>Report date</span></div></aside></section>${practicalInsights(r,s)}${researchFindings(r)}${r.mode==='live'&&purchaseProfiles.has(r.profile)&&r.insightInterests?.purchaseCondition?html`<p class="fine">Purchase scope: ${r.insightInterests.purchaseCondition==='any'?'Any matching condition · lowest combined verified same-basis offer, not a preference for a condition':r.insightInterests.purchaseCondition+' only'} · U.S. market (USD), one-time sticker prices before unspecified taxes and fees.</p>`:''}${nextSteps(r,s)}${operatorView()?html`<details class="method"><summary>Research details</summary>${researchQuality(r)}${stageUsage(r)}</details>${r.allowance?html`<details class="preferences"><summary>Private testing allowance at the time of research</summary>${allowanceView(r.allowance)}</details>`:''}`:researchQuality(r)}${r.context?html`<div class="noteline"><b>Your goals and preferences</b><p>${r.context}</p></div>`:''}${valueNote(r,s)}${compatibilityNote(r)}<h2 class="subhead">Strengths and trade-offs</h2><div class="cards">${tradeoffs(r,s)}</div><h2 class="subhead">Limits of this comparison</h2><ul class="notes">${r.warnings.filter(w=>operatorView()||!/\bAI\b|Tavily|API|credit|provider|extract|retry|cached|neuron/i.test(w)).map(w=>html`<li>${w}</li>`)}<li>Unknown and conflicting values are not treated as zero. Review group weights and strict limits in Your priorities.</li></ul>`;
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
      if(/required monthly fees/i.test(text))summary+=' Includes required monthly fees.';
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

function comparison(r) {
  return html`<h2>Side by side.</h2><p class="lede">Reported details provide context. Unknown means evidence is missing. Only comparable measurements can affect scores.</p><div class="tablewrap" tabindex="0" aria-label="Scrollable comparison table"><table><thead><tr><th scope="col">Criterion</th>${r.options.map(o=>html`<th scope="col">${o.name}</th>`)}</tr></thead><tbody>${backgroundRows(r)}${Object.entries(r.rows).map(([k,row])=>html`<tr><th scope="row">${metrics[k].label}<small>${metrics[k].basis}</small></th>${r.options.map(o=>{const cell=row[o.id];return html`<td><b>${cell.value===null?cell.status==='Conflict'?'Conflicting values':'Unknown':format(k,cell.value)}</b>${cell.configurations?.length ? html`<small>Reported · available ${k==='ram'?'memory':'storage'} options: ${cell.configurations.join(', ')} GB</small>` : ''}${cell.priceBasis ? html`<small>Confirmed offer: ${cell.priceBasis}</small>` : ''}${Number.isFinite(cell.value)&&r.mode==="live"&&cell.claims.length?html`<small>Verified measurement</small>`:""}${cell.status==='Unknown'?'':quality(cell)}${refs(cell)}</td>`;})}</tr>`)}</tbody></table></div>${manufacturerDetails(r)}`;
}

function experiences(r) {
  const items = experienceGroups(r).filter(f=>r.sources.some(x=>x.id===f.sourceId&&x.optionId===f.optionId&&x.excerpt.includes(f.quote)&&!x.localIdentity?.contextOnly));
  const sample = r.sources.filter(s=>s.category==='Sample experience');
  return html`<p class="lede">Firsthand accounts describe one person’s experience. Official claims appear in Comparison and Evidence.</p>${!items.length?html`<p>No checked firsthand accounts or independent reviews were available. Open Evidence to inspect the sources or add your own notes.</p>`:''}${['Owner experience','Independent test','Review observation'].filter(()=>items.length).map(kind=>html`<section class="reportsection"><h2>${kind==='Owner experience'?'Firsthand user experience':kind}</h2>${kind==='Owner experience'?html`<p>Each account reflects one person's experience.</p>`:''}${items.some(f=>f.kind===kind)?items.filter(f=>f.kind===kind).map(f=>html`<article class="panel"><h3>${r.options.find(o=>o.id===f.optionId)?.name}</h3><p>${findingText(f)}</p></article>`):html`<p>No checked ${kind.toLowerCase()} available.</p>`}</section>`)}${sample.map(s=>html`<p>${s.title} · ${s.excerpt} ${sourceButton(s.id)}</p>`)}${unmatchedSummary(r)}`;
}
function evidence(r,s) {
  const userPanel=html`<section class="panel"><h3>Your information</h3><p>Add a public link or notes for each option. These stay in this browser and are not independently verified. Original research and citations stay unchanged. Use What-if analysis or Your priorities to test assumptions.</p>${r.options.map(o=>html`<fieldset class="optionbox"><legend>${o.name}</legend><label>Public source link<input type="url" data-user="url" data-id="${o.id}" maxlength="1800" placeholder="https://" value="${s.userEvidence?.[o.id]?.url||''}"></label><label>Information you found<textarea data-user="notes" data-id="${o.id}" rows="3" maxlength="2400" placeholder="Exact model, configuration, price, availability or other details">${s.userEvidence?.[o.id]?.notes||''}</textarea></label><button type="button" class="quiet" data-user-save="${o.id}">Keep information with report</button><p class="fine" id="user-note-${o.id}" role="status">${s.userEvidence?.[o.id]?'User-provided · not verified':''}</p>${publicURL(s.userEvidence?.[o.id]?.url)?html`<a class="textlink" href="${publicURL(s.userEvidence[o.id].url)}" target="_blank" rel="noopener noreferrer">Open your source ↗</a>`:''}</fieldset>`)}</section>`;
  const groups = [...new Set(r.sources.map(s => s.category))];
  const leads=[...new Map((r.sourceDiagnostics||[]).filter(d=>d.candidateTitle&&publicURL(d.url)).map(d=>[d.optionId+'|'+d.url,d])).values()];
  const leadPanel=leads.length?html`<details class="panel"><summary>Search results needing identity confirmation</summary><p>These leads may help locate the right option. They have not passed source validation and cannot support facts or scores.</p><ul>${leads.map(d=>html`<li>${r.options.find(o=>o.id===d.optionId)?.name} · <a href="${publicURL(d.url)}" target="_blank" rel="noopener noreferrer">${d.candidateTitle}</a><small>${d.reason}</small></li>`)}</ul></details>`:'';
  return html`<h2>Sources and evidence.</h2><p class="lede">Inspect the excerpt, where it came from, and what it supports.</p>${userPanel}${leadPanel}${r.highlights?.length?html`<p>${['completed','cached'].includes(r.insightStatus?.state)?'AI-selected reading order':'Suggested reading order'} · ${r.highlights.map(sourceButton)}</p>`:''}${!groups.length?html`<p class="empty">No exact-match sources were retained. Try a more specific name or add a reviewed document.</p>`:''}${groups.map(g=>html`<section class="reportsection"><h3>${g}</h3>${r.sources.filter(s=>s.category===g).map(s=>{
 const contextual=officialDocumentDetails([s]);
 const uses=Object.entries(r.rows).flatMap(([key,row])=>row[s.optionId].claims.filter(c=>c.sourceId===s.id).map(c=>html`<li><b>${metrics[key].label}</b> · “${c.quote}”<small>${row[s.optionId].status} · ${row[s.optionId].reason}</small></li>`));
 return html`<article class="source" id="source-${s.id}" tabindex="-1"><div class="sourcetitle"><span class="sourceid">${s.id.toUpperCase()}</span><h4>${plainEvidence(s.title).replace(/<\/?u>/gi,'')}</h4></div><p class="fine">${r.options.find(o=>o.id===s.optionId)?.name} · Retrieved ${prettyDate(s.retrieved)} · ${s.published?'Published '+s.published:'Publication date unknown'}${s.offerObservation?' · Offer checked '+prettyDate(s.offerObservation.retrieved):''}</p><details><summary>Original evidence</summary><blockquote>${s.excerpt}</blockquote></details>${contextual.length?html`<details><summary>Manufacturer configuration records (${contextual.length})</summary><ul class="findings">${contextual.map(d=>html`<li><b>${d.basis}</b> · “${d.quote}”</li>`)}</ul></details>`:''}${uses.length?html`<details><summary>Supported measurements (${uses.length})</summary><ul class="findings">${uses}</ul></details>`:html`<p class="fine">Context only. No scored measurement uses this excerpt.</p>`}${s.category==='User document'&&publicURL(s.providedURL)?html`<a class="textlink" href="${publicURL(s.providedURL)}" target="_blank" rel="noopener noreferrer">Open user-provided link (not verified) ↗</a>`:''}${publicURL(s.url)?html`<a class="textlink" href="${publicURL(s.url)}" target="_blank" rel="noopener noreferrer">Open original source ↗</a>`:''}</article>`;})}</section>`)}`;
}

function ratingFields(r,s,k) {
  const table=k==='personal'?s.ratings:s.customPriorities[k].ratings||{};
  return html`<p class="fine">Rate every option on this same goal: 1 falls short, 3 partly meets it, 5 meets it. Choose a supporting source or explicitly mark your own assessment.</p>
    ${r.options.map(o=>html`<fieldset class="optionbox"><legend>${o.name}</legend><label>Rating for ${criterionInfo(k,s).label}<select data-rating="value" data-priority="${k}" data-id="${o.id}"><option value="">Unrated</option>${[1,2,3,4,5].map(n=>html`<option value="${n}" ${table?.[o.id]?.value===n?'selected':''}>${n} / 5</option>`)}</select></label><label>Basis for rating<select data-rating="sourceId" data-priority="${k}" data-id="${o.id}"><option value="">Choose basis</option><option value="assumption" ${table?.[o.id]?.sourceId==='assumption'?'selected':''}>My assessment (not a researched fact)</option>${r.sources.filter(src=>src.optionId===o.id).map(src=>html`<option value="${src.id}" ${table?.[o.id]?.sourceId===src.id?'selected':''}>${src.id.toUpperCase()} · ${src.title}</option>`)}</select></label></fieldset>`)}`;
}
function priorities(r,s) {
  const keys=priorityList(r,s),label=k=>criterionInfo(k,s).label;
  const control=k=>{
    const info=criterionInfo(k,s),custom=s.customPriorities?.[k],w=s.weights[k]||0;
    return html`<div class="control"><label for="weight-${k}">${info.label} <output id="out-${k}">${w}</output></label><input id="weight-${k}" type="range" min="0" max="5" step="1" value="${w}" data-weight="${k}"><small>${info.basis}</small>
      ${needsBasis(r,k,s)?html`<label class="check"><input type="checkbox" data-match="${k}" ${s.comparable[k]?'checked':''}> I checked that the basis matches for every option.</label>`:''}
      ${k==='performance'||k==='batteryTest'?html`<small>${performanceCriterion(r,k==='batteryTest'?'battery':undefined)?.label||'No verified matching test for this priority.'}</small>`:''}
      ${k==='total'?html`<small>Set and confirm the cost assumptions in What-if analysis. This replaces component costs.</small>`:''}
      ${k==='personal'||custom?html`<details ${custom?'open':''}><summary>Rate each option</summary>${ratingFields(r,s,k)}</details>`:''}
      ${custom?html`<button type="button" class="quiet" data-remove-priority="${k}">Remove ${custom.label}</button>`:''}
    </div>`;
  };
  const limitKeys=[...new Set([...Object.keys(r.rows),...keys])].filter(k=>criterionInfo(k,s));
  return html`<div class="reportcols"><section><h2>Your priorities.</h2><p class="lede">Set importance from zero to five. Zero removes a measurement from the estimate. Four or five means missing evidence can block a recommendation.</p>
    ${Object.keys(groups).filter(g=>keys.some(k=>criterionGroup(k,s)===g)).map(g=>html`<section class="reportsection"><h3>${groups[g]}</h3><small>One group weight, even when several measurements are selected.</small>${keys.filter(k=>criterionGroup(k,s)===g).map(control)}</section>`)}
    <details class="method" open><summary>Add a personal priority</summary><label>What should matter?<input id="new-priority" maxlength="80" placeholder="e.g. Ease of use"></label><label>Group related to<select id="new-group">${Object.entries(groups).map(([id,name])=>html`<option value="${id}" ${id==='personal'?'selected':''}>${name}</option>`)}</select></label><button type="button" class="quiet" id="add-priority">＋ Add priority</button><p id="priority-message" class="fine" role="status"></p></details>
    <h3>Strict requirements</h3><p>These are pass/fail limits, separate from importance weights. Unknown requirements must be checked before recommending an option.</p>
    ${r.researchInstructions?html`<p class="fine">Research instructions · ${r.researchInstructions}</p>`:''}<p>${r.requirements||'No written deal-breaker entered.'}</p>${r.requirements?r.options.map(o=>html`<label>${o.name}<select data-check="${o.id}"><option value="">Unconfirmed</option><option value="yes" ${s.checks[o.id]===true?'selected':''}>Meets the requirement</option><option value="no" ${s.checks[o.id]===false?'selected':''}>Does not meet it</option></select></label>`):''}
    <details class="method"><summary>Set exact minimum or maximum requirements</summary><p>Leave a limit empty to remove it. These limits apply even if the related preference has an importance of zero.</p>${limitKeys.map(k=>html`<div class="control"><label>${label(k)} · rule<select data-limit="operator" data-key="${k}"><option value="min" ${s.limits[k]?.operator==='min'?'selected':''}>At least</option><option value="max" ${s.limits[k]?.operator==='max'?'selected':''}>At most</option></select></label><label>${label(k)} · limit (${criterionInfo(k,s).unit||performanceCriterion(r)?.unit||'test units'})<input type="number" min="0" max="100000000" step="any" data-limit="value" data-key="${k}" placeholder="No requirement" value="${s.limits[k]?.value??''}"></label></div>`)}</details>
    <p class="fine">Budget is a separate strict limit in What-if analysis.</p>
    </section><aside id="results" aria-live="polite">${ranking(r,s)}</aside></div>`;
}
function whatif(r,s) {
  const k=priceKey(r.profile),mixed=mixedDecision(r).combinedCosts;
  const field=(o,group,label,placeholder='Enter amount')=>html`<label>${label}<input type="number" min="0" max="10000000" step=".01" data-group="${group}" data-id="${o.id}" value="${s[group]?.[o.id]??''}" placeholder="${placeholder}"></label>`;
  const base=(o,row)=>Number.isFinite(r.rows[row]?.[o.id]?.value)?money(r.rows[row][o.id].value)+' researched':'Unknown';
  const mixedFields=o=>html`<p class="fine">Use comparable costs for the same use. Enter zero only for a charge that does not apply. Do not include a per-trip expense again in monthly costs.</p>
      ${field(o,'scenarioUpfront','One-time cost (USD)',base(o,'upfront')==='Unknown'?base(o,'price'):base(o,'upfront'))}
      ${field(o,'scenarioMonthly','Monthly cost (USD)',base(o,'monthly'))}
      ${r.profile==='transport'?field(o,'scenarioPerTrip','Cost per trip (USD)',base(o,'trip')):''}`;
  return html`<div class="reportcols"><section><h2>What if things change?</h2><p class="lede">Try your own assumptions. The original source values stay visible in Comparison.</p><label>Time horizon (months)<input type="number" data-setting="months" min="1" max="120" step="1" value="${s.months}"></label><label>Maximum ${mixed?'total cost':metrics[k].label.toLowerCase()} (USD)<input type="number" data-setting="budget" min="0" max="10000000" step=".01" placeholder="No limit" value="${s.budget??''}"></label>
    ${mixed&&r.profile==='transport'?html`<label>Trips per month (same type of trip for both options)<input type="number" data-setting="tripsPerMonth" min="0" max="10000" step="any" value="${s.tripsPerMonth??''}" placeholder="Unknown"></label>`:''}
    ${r.options.map(o=>html`<fieldset class="optionbox"><legend>${o.name}</legend>${mixed?mixedFields(o):html`<label>Hypothetical ${metrics[k].label.toLowerCase()} (USD)<input type="number" data-group="assumedPrices" data-id="${o.id}" min="0" max="10000000" step=".01" placeholder="Use researched price" value="${s.assumedPrices?.[o.id]??''}"></label>${r.profile==='laptop'?html`<label>Assumed RAM in this offer (GB)<input type="number" min="1" max="512" step="1" data-hardware="ram" data-id="${o.id}" value="${s.scenarioHardware?.[o.id]?.ram??''}" placeholder="Unknown"></label><label>Assumed SSD in this offer (GB)<input type="number" min="1" max="16000" step="1" data-hardware="ssd" data-id="${o.id}" value="${s.scenarioHardware?.[o.id]?.ssd??''}" placeholder="Unknown"></label><label class="check"><input type="checkbox" data-hardware-check="${o.id}" ${s.scenarioHardwareConfirmed?.[o.id]?'checked':''}> I checked that these sizes and the hypothetical price refer to the same available offer. User assumption, not verified research.</label>`:''}<label>Change to ${metrics[k].label.toLowerCase()} (USD)<input type="number" data-group="adjustments" data-id="${o.id}" min="-1000000" max="1000000" step=".01" value="${s.adjustments[o.id]||0}"></label>${['rent','monthly'].includes(k)&&Object.hasOwn(r.rows,'upfront')&&!Number.isFinite(r.rows.upfront[o.id]?.value)?field(o,'scenarioUpfront','Assumed base one-time cost (USD; zero if none)','Unknown'):''}${!['rent','monthly'].includes(k)&&Object.hasOwn(r.rows,'monthly')&&!Number.isFinite(r.rows.monthly[o.id]?.value)?field(o,'scenarioMonthly','Assumed base monthly cost (USD; zero if none)','Unknown'):''}<label>Additional monthly costs (USD)<input type="number" min="0" max="100000" step=".01" data-group="extraMonthly" data-id="${o.id}" value="${s.extraMonthly[o.id]||0}"></label><label>Additional one-time costs (USD)<input type="number" min="0" max="1000000" step=".01" data-group="extraUpfront" data-id="${o.id}" value="${s.extraUpfront[o.id]||0}"></label>`}</fieldset>`)}
    ${mixed?'':html`<label class="check"><input type="checkbox" data-match="${k}" ${s.comparable[k]?'checked':''}> ${r.profile==='housing'?'I checked the same room type, occupancy, fees and lease dates.':r.profile==='service'?'I checked the same plan coverage and billing period.':'I checked equivalent offers and purchase terms.'}</label>`}
    <label class="check"><input type="checkbox" data-totals="true" ${s.compareTotals?'checked':''}> I checked every option. Use complete totals in my score.</label><small>Leave unchecked to explore totals without scoring them. Total cost replaces overlapping price measures. Change the time horizon to compare one-time and recurring costs.</small><br><button class="quiet" id="reset">Reset scenario</button></section><aside><div id="costs" aria-live="polite">${costs(r,s)}${valueNote(r,s)}</div><div id="results" aria-live="polite">${ranking(r,s)}</div></aside></div>`;
}

function costs(r, s) {
  const totals=r.options.map(o=>costEstimate(r,s,o.id));
  const complete=totals.every(c=>Number.isFinite(c?.total)&&!c.omitted?.length);
  const ranked=score(r,s).ranked;
  const gap=complete&&totals.length===2?totals[0].total-totals[1].total:null;

  return html`<div class="panel costpanel"><p class="eyebrow">Estimated cost · ${s.months} months</p>${r.options.map(o=>{const c=costEstimate(r,s,o.id);return html`<div><span>${o.name}${c?.omitted?.length?html`<small>Subtotal; missing ${c.omitted.join(', ')}</small>`:''}</span><strong>${c?money(c.total):'Unknown'}</strong></div>`;})}${gap===null?'':html`<p><b>${gap===0?'Equal totals':r.options[gap>0?1:0].name+' costs '+money(Math.abs(gap))+' less over '+s.months+' months.'}</b></p>`}${Number.isFinite(s.budget)?html`<p>Budget · ${money(s.budget)} ${mixedDecision(r).combinedCosts?'total':metrics[priceKey(r.profile)].label}</p>${ranked.map(x=>html`<p>${x.name} · ${x.issues.find(i=>i.label==='Budget')?.state||'Within budget'}</p>`)}`:''}<p class="fine">Includes supported purchase or recurring charges and the extra costs entered here. Refundable deposits and unspecified costs are excluded. A subtotal with missing base costs cannot be scored. Confirm the assumptions to use a complete total in personal fit.</p></div>`;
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
    const results = main.querySelector('#results');
    if (results) mount(results, ranking(r, s));
    const panel = main.querySelector('#costs');
    if (panel) mount(panel, html`${costs(r,s)}${valueNote(r,s)}`);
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
