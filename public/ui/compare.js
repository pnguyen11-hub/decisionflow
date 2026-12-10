import {aiBudget} from '../lib/ai-budget.js';
import { initialWeights } from "../lib/preferences.js";
import { researchInterests, searchPlan } from '../lib/research-plan.js';
import { allowanceView } from './allowance.js';
import {
  html,
  mount,
  main,
  identity,
  focusTitle,
  announce
} from './view.js';
import {
  profileFor,
  profileLabels,
  criteriaFor,
  metrics,
  ambiguous,
  publicURL,
  validateOptions
} from '../lib/domain.js';
import {
  extract
} from '../lib/files.js';
import {
  recentEvidence, rememberEvidence
} from '../lib/storage.js';
import {
  readStream,
  localReport,
  attachDetails
} from '../lib/local-report.js';
import {
  defaultSettings, priceKey
} from '../lib/scoring.js';
const allowanceBox = html`<details class="preferences"><summary>Private testing allowance</summary><button class="quiet" type="button" data-check-allowance>Check remaining allowance</button><div data-allowance role="status"></div></details>`;
const empty = () => ({
  name: '',
  url: '',
  notes: '',
  filename: '',
  published: ''
});
export function comparison(onReport, old) {
  const privateState=document.querySelector('meta[name="df-private"]')?.content ||
    (['127.0.0.1','localhost'].includes(location.hostname) && new URLSearchParams(location.search).get('preview')==='local' ? 'restart':'');
  const localMessage={
    locked:'Open the browser from Preview.command to unlock private web research.',
    recovered:'This preview only opens cached evidence.',
    setup:'Connect Tavily and Workers AI in the Preview.command window, then reopen the preview.',
    restart:'Close the old preview window in Terminal and reopen the updated Preview.command.'
  }[privateState];
  const draft = {
    options: old ? old.options.map(o => {
      const src = old.sources.find(s => s.category === 'User document' && s.optionId === o.id);
      return {
        ...empty(),
        ...o,
        notes: src?.excerpt || '',
        filename: src?.title || '',
        published: src?.published || ''
      };
    }) : [empty(), empty()],
    context: old?.context || '',
    requirements: old?.requirements || '',
    profile: old?.profile || '',
    sensitive: old?.highStakes || false,
    budget: '',
    weights: {}
  };
  let options, reading = false,
    pending = false;
  const preamble = (step, title, copy) =>
    html`<p class="eyebrow">Comparison workspace · ${step} of 2</p><h1>${title}</h1><p class="lede">${copy}</p>`;

  function wireAllowance() {
    const button = main.querySelector('[data-check-allowance]');
    if (!button) return;
    const out = main.querySelector('[data-allowance]');
    button.onclick = async () => {
      button.disabled = true;
      out.textContent = 'Checking the free allowance…';
      try {
        const response = await fetch('/api/research', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({action: 'allowance'})
        });
        const data = await response.json();
        if (data.allowance) mount(out, html`${data.error || ''}${allowanceView(data.allowance)}`);
        else out.textContent = data.error || 'Could not read the testing allowance.';
      } catch {
        out.textContent = 'Could not read the testing allowance. Reopen Preview.command and try again.';
      } finally {
        button.disabled = false;
      }
    };
  }
  function first() {
    identity('Start a comparison');
    mount(main,
      html`<div class="wrap narrow page">${preamble(1,'What are your options?','Enter two names. DecisionFlow will look up both options and link the evidence it finds.')}<form id="options"><div class="optionlist">${draft.options.map((o,i)=>html`<fieldset class="optionbox" data-index="${i}"><legend>Option ${String.fromCharCode(65+i)}</legend>${draft.options.length>2?html`<button class="quiet remove" type="button" data-remove="${i}">Remove</button>`:''}<label>Name or website<input name="name" maxlength="1800" value="${o.name}" placeholder="${i===0?'e.g. MacBook Air 13-inch M4':'e.g. MacBook Pro 14-inch M4'}"></label><details ${o.url||o.notes?'open':''}><summary>Optional sources · link, screenshot, or PDF</summary><label>Public website<input name="url" type="url" value="${o.url}" placeholder="https://"></label><label>Document or screenshot<input name="file" type="file" accept="application/pdf,image/png,image/jpeg"></label><small>English PNG or JPEG, or a text PDF. Up to 5 MB. Files are read in your browser.</small><label>Review or enter source text<textarea name="notes" rows="3" maxlength="2400" placeholder="Check the option, units and figures before continuing.">${o.notes}</textarea></label><label>Source date, if shown<input type="date" name="published" max="${new Date().toISOString().slice(0,10)}" value="${o.published}"></label><small role="status" class="filemsg">${o.filename}</small></details></fieldset>`)}</div><div class="actions spread">${draft.options.length<4?html`<button class="quiet" id="add" type="button">＋ Add option</button>`:''}<button class="button primary" type="submit">Review criteria and cost →</button></div><p class="error" role="alert"></p></form>${privateState==='connected'?allowanceBox:''}</div>`
      );
    wireAllowance();
    const form = main.querySelector('form');

    function sync() {
      form.querySelectorAll('fieldset').forEach((el, i) => {
        for (const k of ['name', 'url', 'notes', 'published']) draft.options[i][k] = el.elements[k].value.trim();
      });
    }
    form.oninput = sync;
    const add = form.querySelector('#add');
    if (add) add.onclick = () => {
      if (reading) return;
      sync();
      draft.options.push(empty());
      first();
      main.querySelector('fieldset:last-child input').focus();
    };
    form.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => {
      if (reading) return;
      sync();
      draft.options.splice(Number(b.dataset.remove), 1);
      first();
      main.querySelector('input').focus();
    });
    form.querySelectorAll('input[type=file]').forEach(el => el.onchange = async () => {
      const f = el.closest('fieldset'),
        i = Number(f.dataset.index),
        msg = f.querySelector('.filemsg'),
        file = el.files[0];
      if (!file) return;
      reading = true;
      form.querySelectorAll('button,input[type=file]').forEach(b => b.disabled = true);
      msg.textContent = 'Reading file on this device…';
      try {
        const r = await extract(file);
        f.elements.notes.value = r.text;
        draft.options[i].filename = file.name.slice(0, 120);
        msg.textContent = 'Review the extracted text. ' + r.note;
        if (!f.elements.name.value) f.elements.name.value = file.name.replace(/\.[^.]+$/, '').slice(0, 100);
        sync();
      } catch (err) {
        msg.textContent = err.message.includes('module') || err.message.includes('fetch') ?
          'The local reader is unavailable. Type the source text below.' : err.message;
        el.value = '';
      } finally {
        reading = false;
        form.querySelectorAll('button,input[type=file]').forEach(b => b.disabled = false);
      }
    });
    form.onsubmit = e => {
      e.preventDefault();
      if (reading) return;
      sync();
      try {
        for (const o of draft.options) {
          if (!o.url && /^https:\/\//i.test(o.name)) {
            o.url = o.name;
            o.name = '';
          }
          if (!o.name && o.url && publicURL(o.url)) {
            const u = new URL(o.url),
              slug = u.pathname.split('/').filter(Boolean).pop();
            o.name = (slug ? decodeURIComponent(slug).replace(/[-_]/g, ' ') : u.hostname.replace(/^www\./, '')).slice(0,
              100);
          }
          if (!o.name && o.notes) o.name = o.notes.split(/[\n;.]/)[0].trim().slice(0, 100);
        }
        options = validateOptions(draft.options);
        draft.profile = profileFor(options.map(o => o.name));
        second();
        focusTitle();
      } catch (err) {
        form.querySelector('.error').textContent = err.message;
      }
    };
  }

  function second() {
    identity('Set your priorities');
    mount(main,
      html`<div class="wrap narrow page">${preamble(2,'What matters to you?','Review the options and choose how to research them. Personal details stay in this browser.')}<button id="back" class="quiet">← Edit options</button><div class="optionchips">${options.map(o=>html`<span>${o.name}</span>`)}</div>${options.some(o=>ambiguous(o.name))?html`<p class="notice">Add the MacBook display size and chip for an exact match. Research skips models that are still unclear.</p>`:''}<form><label>Decision type<select name="profile">${Object.keys(profileLabels).map(k=>html`<option value="${k}" ${k===draft.profile?'selected':''}>${profileLabels[k]}</option>`)}</select></label><p class="hint" id="criteria"></p><details class="preferences" ${draft.context||draft.requirements?'open':''}><summary>Personal goals and limits <small>Optional</small></summary><label>Intended use, goals or preferences<textarea name="context" rows="2" maxlength="600">${draft.context}</textarea></label><label>Deal-breakers or requirements<textarea name="requirements" rows="2" maxlength="350">${draft.requirements}</textarea></label><label>Maximum budget (USD)<input name="budget" type="number" min="0" max="10000000" step=".01" value="${draft.budget}"></label><small id="budget-basis"></small><label class="check"><input type="checkbox" name="sensitive" ${draft.sensitive?'checked':''}> This involves a medical, legal, financial, or other high-stakes decision.</label></details><fieldset class="modebox"><legend>Research method</legend><label class="radio" id="reuse-label" hidden><input type="radio" name="method" value="reuse"><span></span></label><label class="radio"><input type="radio" name="method" value="live" checked> Automatic web research</label><p class="hint">Tavily receives option names and public website hints. Workers AI checks public source text for facts and findings. Your files, budget and personal notes stay here.</p><label class="radio"><input type="radio" name="method" value="replay"> Rebuild from saved searches · zero provider calls</label><label class="radio"><input type="radio" name="method" value="retry-analysis"> Retry Workers AI with saved searches · zero Tavily credits</label><label id="codebox">Private access code<input type="password" name="code" autocomplete="off" maxlength="500"></label>${draft.options.some(o=>o.notes.trim())?html`<label class="radio"><input type="radio" name="method" value="documents"> Use only my reviewed notes</label><p class="hint">Build a report from the notes you added. This uses no search credits.</p>`:''}</fieldset><p id="estimate" aria-live="polite"></p><button type="button" class="button primary" id="run">Research these options →</button><div id="progress" role="status"></div><p class="error" role="alert"></p></form>${privateState==='connected'?allowanceBox:''}</div>`
      );
    wireAllowance();
    const form = main.querySelector('form'),
      els = form.elements,
      progress = form.querySelector('#progress');

    function sync() {
      draft.sensitive = els.sensitive.checked;
      for (const k of ['context', 'requirements', 'budget', 'profile']) draft[k] = els[k].value;
    }
    const detected = profileFor(options.map(o=>o.name));
    els.profile.disabled=detected!=='general';
    if(localMessage)form.querySelector('.error').textContent=localMessage;
    let cached;

    function criteria() {
      sync();
      cached = null;
      if (!old) {
        try {
          cached = recentEvidence(options, draft.profile);
        } catch {}
      }
      const reuse = form.querySelector('#reuse-label');
      reuse.hidden = !cached;
      if (cached) {
        reuse.querySelector('span').textContent = 'Reuse recent web sources from ' + cached.date.slice(0, 10) +
          ' · no credits';

      } else if (els.method.value === 'reuse') els.method.value = 'live';
      form.querySelector('#codebox').hidden = Boolean(privateState) || !['live','replay','retry-analysis'].includes(els.method.value);
      main.querySelector('#criteria').textContent = 'Suggested criteria · ' + criteriaFor(draft.profile, options.map(o=>o.name)).map(k => metrics[k]
        .label).join(', ');
      main.querySelector('#budget-basis').textContent = ['housing', 'service', 'transport'].includes(draft.profile) ?
        'Compared with monthly rent or monthly cost.' : 'Compared with the purchase price.';
    }
    function estimate() {
      const n = searchPlan(options, els.profile.value, researchInterests([els.context.value,els.requirements.value].join(' '),els.budget.value)).length;
      const budget=aiBudget(options.length,els.method.value==='live');
      form.querySelector('#estimate').textContent = privateState === 'recovered' ? 'Maximum usage is 0 Tavily credits and 0 Workers AI calls, including readiness.' : els.method.value === 'live' && n ? 'Maximum cost for this run: ' + n + ' Tavily credits (basic searches and at most one selective basic Extract batch within the same limit) and '+budget.calls+' Workers AI calls at most (readiness, per-option extraction, insights). Estimated conservative ceiling: '+budget.neurons+' Neurons. Cached stages can lower this.' : els.method.value==='retry-analysis' ? 'Maximum cost: 0 Tavily credits and '+budget.calls+' Workers AI calls (estimated ceiling '+budget.neurons+' Neurons). Completed stages are reused.' : 'Maximum cost: 0 credits and 0 AI calls.';
    }
    els.profile.onchange = () => { criteria(); estimate(); };
    criteria();
    estimate();
    main.querySelector('#back').onclick = () => {
      if (!pending) {
        sync();
        first();
        focusTitle();
      }
    };
    form.oninput=estimate;
    form.onchange = () => {
      estimate();
      main.querySelector('#codebox').hidden = Boolean(privateState) || !['live','replay','retry-analysis'].includes(els.method.value);
    };
    form.onsubmit = e => e.preventDefault();
    form.onkeydown = e => {
      if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') e.preventDefault();
    };
    form.querySelector('#run').onclick = async e => {
      if (!e.isTrusted || pending || !form.reportValidity()) return;
      sync();
      const error = form.querySelector('.error');
      error.textContent = '';
      progress.textContent = '';
      const replay = els.method.value==='replay' || els.method.value==='retry-analysis';
      const researchAction=replay?els.method.value:'research';
      const live = els.method.value === 'live' || replay,
        code = els.code.value;
      els.code.value = '';
      if (live && localMessage) {error.textContent=localMessage;return;}
      if (live && !privateState && !code) {
        error.textContent = 'Enter your access code for live research.';
        els.code.focus();
        return;
      }
      pending = true;
      for (const el of form.elements) el.disabled = true;
      main.querySelector('#back').disabled = true;
      try {
        let report;
        if (live) {
          progress.textContent = 'Request sent. Checking access and shared allowance…';
          const resp = await fetch('/api/research', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(!privateState ? {Authorization:'Bearer '+code} : {})
            },
            body: JSON.stringify({
              action: researchAction, requestId: crypto.randomUUID(), options,
              interests:{
                ...researchInterests([draft.context,draft.requirements].join(' '),draft.budget),
                priorityKeys:Object.entries(initialWeights({context:draft.context,rows:Object.fromEntries(criteriaFor(draft.profile,options.map(o=>o.name)).map(k=>[k,{}]))},priceKey(draft.profile))).filter(([,w])=>w>3).map(([k])=>k)
              }, profile: draft.profile
            })
          });
          const raw = await readStream(resp, ev => {
            progress.textContent = ev.stage + (ev.total ? ' · ' + ev.done + '/' + ev.total + ' searches' : '');
          });
          rememberEvidence(raw);
          report = attachDetails(raw, draft);
        } else if (els.method.value === 'reuse' && cached) {
          report = attachDetails({
            ...cached,
            id: crypto.randomUUID(),
            title: options.map(o => o.name).join(' vs '),
            sources: cached.sources.filter(src => src.category !== 'User document')
          }, draft);
        } else report = localReport(options, draft.profile, draft);
        const settings = defaultSettings(report);
        if (draft.budget !== '') settings.budget = Number(draft.budget);
        if (form.isConnected) onReport(report, settings);
      } catch (err) {
        error.textContent = err.message;
        if (err.allowance) {
          const out = main.querySelector('[data-allowance]');
          if (out) {
            out.closest('details').open = true;
            mount(out, allowanceView(err.allowance));
          }
        }
        progress.textContent = '';
      } finally {
        pending = false;
        for (const el of form.elements) el.disabled = false;
        els.profile.disabled=detected!=='general';
        const back = main.querySelector('#back');
        if (back) back.disabled = false;
      }
    };
  }
  first();
}
