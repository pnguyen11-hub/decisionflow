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
  defaultSettings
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
      .value !== null) && (!['commute', 'trip', 'time', 'price', 'ssd'].includes(k) || r.mode === 'demo' || s
      .comparable[k]));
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
    return html`<article class="panel"><h3>${o.name}</h3>${notes.length?html`<ul class="findings">${notes.slice(0,4)}</ul>`:html`<p>No clear advantage or drawback is supported by comparable measurements.</p>`}</article>`;
  });
}

function ranking(r, s) {
  const result = score(r, s);
  return html`<div class="verdict"><p class="eyebrow">Personal fit estimate</p><h2>${result.title}</h2><p>${result.reason}</p><div class="scorelist">${result.ranked.map(x=>html`<div><div><b>${x.name}</b><span>${x.state==='Eligible'?'':x.state+' · '}${x.score===null?'Unscored':number(Math.round(x.score))+' / 100'}</span></div>${x.score===null?'':html`<meter min="0" max="100" value="${x.score??0}" aria-label="${x.name} fit estimate"></meter>`}</div>`)}</div><p class="fine">${result.comparable.length? 'Based on '+result.comparable.map(k=>metrics[k].label.toLowerCase()).join(', ')+'.':'No shared, weighted measurements are available.'}</p></div>`;
}

function valueNote(r,s) {
  const value = practicalValue(r,s,priceKey(r.profile),valueFor);
  return value ? html`<section class="panel"><h3>Value for your use</h3><p>${value.text} ${value.refs.map(sourceButton)}</p></section>` : '';
}
function researchFindings(r) {
  const findings = r.findings || [];
  const tests = r.pairedTests || [];
  if (!findings.length && !tests.length) return '';
  const selected = r.options.flatMap(o=>['Independent test','Review observation','Owner experience'].flatMap(kind=>
    findings.filter(f=>f.optionId===o.id && f.kind===kind).slice(0,1)));
  return html`<section><h2 class="subhead">What people found in use</h2>
    ${tests.map(group=>html`<p><b>${group[0].test}</b> · ${group.map(m=>html`<span>${r.options.find(o=>o.id===m.optionId)?.name}: ${m.value} ${m.unit} ${sourceButton(m.sourceId)} </span>`)}</p>`)}
    <ul class="findings">${selected.map(f=>html`<li><b>${r.options.find(o=>o.id===f.optionId)?.name}</b> · ${f.kind}. ${f.quote} ${sourceButton(f.sourceId)}</li>`)}</ul></section>`;
}
function practicalInsights(r,s) {
  if (!r.insightStatus || r.highStakes) return '';
  const selected=selectInsights(insightCandidates(r,{...r.insightInterests,priorityKeys:Object.keys(s.weights).filter(k=>s.weights[k]>3)}),r.insightSelection,s.weights);
  if(!selected.length) return '';
  return html`<section><h2 class="subhead">Practical insights</h2><p class="fine">${['completed','cached'].includes(r.insightStatus.state)?'AI-selected · checked evidence':'Generated from checked evidence'}</p><div class="cards">${selected.map(c=>html`<article class="panel"><p>${c.text} ${c.sourceIds.map(sourceButton)}</p><small>${c.limitation}</small></article>`)}</div></section>`;
}
function stageUsage(report) {
  if (report.replay && report.tavilyCredits === 0 && report.workersAICalls === 0)
    return html`<p class="fine">${report.recordedReplay?'Rebuilt with saved evidence and recorded AI responses':'Rebuilt from cached evidence'} · 0 Tavily credits · 0 live Workers AI calls, including readiness.</p>`;
  if (!report.stages?.length) return '';
  return html`<details class="preferences"><summary>Credits used by stage</summary><ul>${report.stages.map(x=>html`<li>${x.optionId?report.options.find(o=>o.id===x.optionId)?.name+' · ':''}${x.stage} · ${x.tavilyCredits??'unknown'} Tavily credits${x.workersAICalls!==undefined?' · '+x.workersAICalls+' Workers AI calls':''}${Number.isFinite(x.neurons)?' · '+number(x.neurons)+' Neurons':''} ${x.status?'('+x.status+')':''}</li>`)}</ul></details>`;
}
function overview(r, s) {
  return html`<section class="overviewgrid">${ranking(r,s)}<aside class="panel record"><p class="eyebrow">Research record</p><div><strong>${r.sources.length}</strong><span>Sources retained</span></div><div><strong>${r.options.length}</strong><span>Options compared</span></div><div><b>${prettyDate(r.date)}</b><span>Report date</span></div></aside></section>${stageUsage(r)}${r.allowance?html`<details class="preferences"><summary>Private testing allowance at the time of research</summary>${allowanceView(r.allowance)}</details>`:''}${r.context?html`<div class="noteline"><b>Your goals and preferences</b><p>${r.context}</p></div>`:''}${valueNote(r,s)}${practicalInsights(r,s)}${researchFindings(r)}<h2 class="subhead">Strengths and trade-offs</h2><div class="cards">${tradeoffs(r,s)}</div><h2 class="subhead">Limits of this comparison</h2><ul class="notes">${r.warnings.map(w=>html`<li>${w}</li>`)}<li>Unknown and conflicting values are excluded from the fit estimate. Review the suggested weights in Your priorities.</li></ul>`;
}

function comparison(r) {
  return html`<h2>Side by side.</h2><p class="lede">Each value links to the statement that supports it.</p><div class="tablewrap" tabindex="0" aria-label="Scrollable comparison table"><table><thead><tr><th scope="col">Criterion</th>${r.options.map(o=>html`<th scope="col">${o.name}</th>`)}</tr></thead><tbody>${Object.entries(r.rows).map(([k,row])=>html`<tr><th scope="row">${metrics[k].label}<small>${metrics[k].basis}</small></th>${r.options.map(o=>{const cell=row[o.id];return html`<td><b>${cell.value===null?cell.status==='Conflict'?'Conflicting values':'Unknown':format(k,cell.value)}</b>${cell.configurations?.length ? html`<small>Storage options: ${cell.configurations.join(', ')} GB</small>` : ''}${quality(cell)}${refs(cell)}</td>`;})}</tr>`)}</tbody></table></div>`;
}

function experiences(r) {
  const items = r.findings || [];
  const sample = r.sources.filter(s=>s.category==='Sample experience');
  return html`${['Owner experience','Independent test','Review observation'].map(kind=>html`<section class="reportsection"><h2>${kind}</h2>${kind==='Owner experience'?html`<p>Each account reflects one person's experience.</p>`:''}${items.some(f=>f.kind===kind)?items.filter(f=>f.kind===kind).map(f=>html`<article class="panel"><h3>${r.options.find(o=>o.id===f.optionId)?.name}</h3><p>${f.quote} ${sourceButton(f.sourceId)}</p></article>`):html`<p>No matching sources with a checked observation.</p>`}</section>`)}${sample.map(s=>html`<p>${s.title} · ${s.excerpt} ${sourceButton(s.id)}</p>`)}`;
}
function evidence(r) {
  const groups = [...new Set(r.sources.map(s => s.category))];
  return html`<h2>Sources and evidence.</h2><p class="lede">Inspect the excerpt, where it came from, and what it supports.</p>${r.highlights?.length?html`<p>AI-selected reading order · ${r.highlights.map(sourceButton)}</p>`:''}${!groups.length?html`<p class="empty">No exact-match sources were retained. Try a more specific name or add a reviewed document.</p>`:''}${groups.map(g=>html`<section class="reportsection"><h3>${g}</h3>${r.sources.filter(s=>s.category===g).map(s=>{
 const uses=Object.entries(r.rows).flatMap(([key,row])=>row[s.optionId].claims.filter(c=>c.sourceId===s.id).map(c=>html`<li><b>${metrics[key].label}</b> · “${c.quote}”<small>${row[s.optionId].status} · ${row[s.optionId].reason}</small></li>`));
 return html`<article class="source" id="source-${s.id}" tabindex="-1"><div class="sourcetitle"><span class="sourceid">${s.id.toUpperCase()}</span><h4>${s.title}</h4></div><p class="fine">${r.options.find(o=>o.id===s.optionId)?.name} · Retrieved ${prettyDate(s.retrieved)} · ${s.published?'Published '+s.published:'Publication date unknown'}</p><details><summary>Original evidence</summary><blockquote>${s.excerpt}</blockquote></details>${uses.length?html`<details><summary>Supported measurements (${uses.length})</summary><ul class="findings">${uses}</ul></details>`:html`<p class="fine">Context only. No scored measurement uses this excerpt.</p>`}${publicURL(s.url)?html`<a class="textlink" href="${publicURL(s.url)}" target="_blank" rel="noopener noreferrer">Open original source ↗</a>`:''}</article>`;})}</section>`)}`;
}

function priorities(r, s) {
  return html`<div class="reportcols"><section><h2>Your priorities.</h2><p class="lede">Set importance from zero to five. Zero removes a criterion from your estimate.</p>${Object.keys(r.rows).filter(k=>metrics[k].direction).map(k=>html`<div class="control"><label for="weight-${k}">${metrics[k].label} <output id="out-${k}">${s.weights[k]}</output></label><input id="weight-${k}" type="range" min="0" max="5" step="1" value="${s.weights[k]}" data-weight="${k}"><small>${metrics[k].basis}</small>${r.mode!=='demo'&&['commute','trip','time','price','ssd'].includes(k)?html`<label class="check"><input type="checkbox" data-match="${k}" ${s.comparable[k]?'checked':''}> I checked that the basis matches for every option.</label>`:''}</div>`)}
 <details class="method"><summary>Rate fit for your intended use</summary><p>Use the same goal for every option. Choose a source for each rating. One means it falls short, three means it partly meets your goal, and five means it meets your goal.</p>
 <label>Importance <output id="out-personal">${s.weights.personal||0}</output><input type="range" min="0" max="5" step="1" data-weight="personal" value="${s.weights.personal||0}"></label>
 ${r.options.map(o=>html`<fieldset class="optionbox"><legend>${o.name}</legend><label>Your rating<select data-rating="value" data-id="${o.id}"><option value="">Unrated</option>${[1,2,3,4,5].map(n=>html`<option value="${n}" ${s.ratings?.[o.id]?.value===n?'selected':''}>${n} / 5</option>`)}</select></label><label>Supporting source<select data-rating="sourceId" data-id="${o.id}"><option value="">Choose evidence</option>${r.sources.filter(src=>src.optionId===o.id).map(src=>html`<option value="${src.id}" ${s.ratings?.[o.id]?.sourceId===src.id?'selected':''}>${src.id.toUpperCase()} · ${src.title}</option>`)}</select></label></fieldset>`)}</details>
 <h3>Requirements</h3><p>${r.requirements||'No deal-breaker entered.'}</p>${r.requirements?r.options.map(o=>html`<label>${o.name}<select data-check="${o.id}"><option value="">Unconfirmed</option><option value="yes" ${s.checks[o.id]===true?'selected':''}>Meets the requirement</option><option value="no" ${s.checks[o.id]===false?'selected':''}>Does not meet it</option></select></label>`):''}
 <details class="method"><summary>How the fit estimate works</summary><p>Only weighted measurements available for every option count. The best value gets 100. Other values lose points by their distance from the best, divided by the largest value in that row (at least one). The final score is the weighted average.</p><p>A recommendation needs at least half the selected weight covered. A gap under four points is a close call. A failed or unchecked deal-breaker can override the score.</p></details></section><aside id="results" aria-live="polite">${ranking(r,s)}</aside></div>`;
}

function whatif(r, s) {
  const k = priceKey(r.profile);
  return html`<div class="reportcols"><section><h2>What if things change?</h2><p class="lede">Try your own assumptions. The original source values stay visible in Comparison.</p><label>Time horizon (months)<input type="number" data-setting="months" min="1" max="120" step="1" value="${s.months}"></label><label>Maximum ${metrics[k].label.toLowerCase()} (USD)<input type="number" data-setting="budget" min="0" max="10000000" step=".01" placeholder="No limit" value="${s.budget??''}"></label>${r.options.map(o=>html`<fieldset class="optionbox"><legend>${o.name}</legend><label>Hypothetical ${metrics[k].label.toLowerCase()} (USD)<input type="number" data-group="assumedPrices" data-id="${o.id}" min="0" max="10000000" step=".01" placeholder="Use researched price" value="${s.assumedPrices?.[o.id]??''}"></label><label>Change to ${metrics[k].label.toLowerCase()} (USD)<input type="number" data-group="adjustments" data-id="${o.id}" min="-1000000" max="1000000" step=".01" value="${s.adjustments[o.id]||0}"></label><label>Additional monthly costs (USD)<input type="number" min="0" max="100000" step=".01" data-group="extraMonthly" data-id="${o.id}" value="${s.extraMonthly[o.id]||0}"></label><label>Additional one-time costs (USD)<input type="number" min="0" max="1000000" step=".01" data-group="extraUpfront" data-id="${o.id}" value="${s.extraUpfront[o.id]||0}"></label></fieldset>`)}<label class="check"><input type="checkbox" data-match="${k}" ${s.comparable[k]?'checked':''}> These prices cover equivalent configurations and conditions.</label><label class="check"><input type="checkbox" data-totals="true"  ${s.compareTotals?'checked':''}> Include this total in my fit estimate. I have checked the cost assumptions for every option.</label><small>Uses an importance of three. Change the time horizon to test how one-time and monthly costs compare.</small><br><button class="quiet" id="reset">Reset scenario</button></section><aside><div id="costs" aria-live="polite">${costs(r,s)}${valueNote(r,s)}</div><div id="results" aria-live="polite">${ranking(r,s)}</div></aside></div>`;
}

function costs(r, s) {
  return html`<div class="panel costpanel"><p class="eyebrow">Estimated cost · ${s.months} months</p>${r.options.map(o=>{const c=costEstimate(r,s,o.id);return html`<div><span>${o.name}</span><strong>${c?money(c.total):'Unknown'}</strong></div>`;})}<p class="fine">Includes supported purchase or recurring charges and the extra costs entered here. Refundable deposits and unspecified costs are excluded. Use the checkbox to include this total in personal fit.</p></div>`;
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
    html`<div class="wrap page report"><p class="eyebrow"><i></i> ${r.mode==='demo'?'Sample report · fictional data':r.mode==='documents'?'Reviewed document report':'Decision report'}</p><div class="reporthead"><h1>${r.title}</h1><button class="button primary" id="save">Save report</button></div><div class="meta">${prettyDate(r.date)} <span>·</span> ${r.options.length} options <span>·</span> ${r.profile}</div>${r.highStakes?html`<p class="notice">This decision can have serious consequences. Review the evidence with a qualified professional.</p>`:''}<nav class="tabs" aria-label="Report sections">${Object.entries(tabs).map(([key,label])=>html`<a href="#${base}/${key}" aria-current="${key===tab?'page':'false'}">${label}</a>`)}</nav><div id="reportbody">${views[tab](r,s)}</div><p id="save-status" role="status"></p>${r.mode!=='demo'?html`<button class="textlink" id="refresh">Refresh research…</button>`:''}</div>`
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
      s.weights.total = el.checked ? 3 : 0;
    } else if (d.rating) {
      s.ratings ??= {};
      s.ratings[d.id] ??= {};
      s.ratings[d.id][d.rating] = d.rating === 'value' ? Number(el.value) : el.value;
    } else if (d.match) s.comparable[d.match] = el.checked;
    else if (d.check) {
      if (!el.value) delete s.checks[d.check];
      else s.checks[d.check] = el.value === 'yes';
    } else if (d.setting || d.group) {
      if (!el.validity.valid || (!el.value && d.setting === 'months')) return;
      const val = Number(el.value);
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
    for (const key of ['months', 'assumedPrices', 'adjustments', 'extraMonthly', 'extraUpfront', 'budget']) s[key] = defaults[key];
    delete s.comparable[priceKey(r.profile)];
    s.compareTotals = false;
    s.weights.total = 0;
    renderReport(r, s, tab, base, go, refresh);
    main.querySelector('#reset').focus();
    announce('Scenario reset.');
  };
  const button = main.querySelector('#refresh');
  if (button) button.onclick = () => refresh(r);
  main.querySelector('#reportbody').onclick = e => {
    const btn = e.target.closest('[data-source]');
    if (btn) go('evidence', btn.dataset.source);
  };
}
