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
  profiles,
  metrics,
  ambiguous,
  publicURL,
  validateOptions
} from '../lib/domain.js';
import {
  extract
} from '../lib/files.js';
import {
  recentEvidence
} from '../lib/storage.js';
import {
  readStream,
  localReport,
  attachDetails
} from '../lib/local-report.js';
import {
  defaultSettings
} from '../lib/scoring.js';
const empty = () => ({
  name: '',
  url: '',
  notes: '',
  filename: '',
  published: ''
});
export function comparison(onReport, old) {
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

  function first() {
    identity('Start a comparison');
    mount(main,
      html`<div class="wrap narrow page">${preamble(1,'What are your options?','Start with two names. A link or a document can help identify the exact option.')}<form id="options"><div class="optionlist">${draft.options.map((o,i)=>html`<fieldset class="optionbox" data-index="${i}"><legend>Option ${String.fromCharCode(65+i)}</legend>${draft.options.length>2?html`<button class="quiet remove" type="button" data-remove="${i}">Remove</button>`:''}<label>Name or website<input name="name" maxlength="1800" value="${o.name}" placeholder="${i===0?'e.g. MacBook Air 13-inch M4':'e.g. MacBook Pro 14-inch M4'}"></label><details ${o.url||o.notes?'open':''}><summary>Add a link, screenshot, or PDF</summary><label>Public website<input name="url" type="url" value="${o.url}" placeholder="https://"></label><label>Document or screenshot<input name="file" type="file" accept="application/pdf,image/png,image/jpeg"></label><small>English PNG or JPEG, or a text PDF. Up to 5 MB. Files are read in your browser.</small><label>Review or enter source text<textarea name="notes" rows="3" maxlength="2400" placeholder="Check the option, units and figures before continuing.">${o.notes}</textarea></label><label>Source date, if shown<input type="date" name="published" max="${new Date().toISOString().slice(0,10)}" value="${o.published}"></label><small role="status" class="filemsg">${o.filename}</small></details></fieldset>`)}</div><div class="actions spread">${draft.options.length<4?html`<button class="quiet" id="add" type="button">＋ Add option</button>`:''}<button class="button primary">Continue →</button></div><p class="error" role="alert"></p></form></div>`
      );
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
        draft.profile = draft.profile || profileFor(options.map(o => o.name));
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
      html`<div class="wrap narrow page">${preamble(2,'What matters to you?','Review the options and choose how to research them. Personal details stay in this browser.')}<button id="back" class="quiet">← Edit options</button><div class="optionchips">${options.map(o=>html`<span>${o.name}</span>`)}</div>${options.some(o=>ambiguous(o.name))?html`<p class="notice">Add the MacBook display size and chip for an exact match. Research skips models that are still unclear.</p>`:''}<form><label>Decision type<select name="profile">${Object.keys(profiles).map(k=>html`<option value="${k}" ${k===draft.profile?'selected':''}>${({housing:'Housing',device:'Devices',transport:'Transportation',service:'Services and plans',general:'Other decision'})[k]}</option>`)}</select></label><p class="hint" id="criteria"></p><details class="preferences" ${draft.context||draft.requirements?'open':''}><summary>Personal goals and limits <small>Optional</small></summary><label>Intended use, goals or preferences<textarea name="context" rows="2" maxlength="600">${draft.context}</textarea></label><label>Deal-breakers or requirements<textarea name="requirements" rows="2" maxlength="350">${draft.requirements}</textarea></label><label>Maximum budget (USD)<input name="budget" type="number" min="0" max="10000000" step=".01" value="${draft.budget}"></label><small id="budget-basis"></small><label class="check"><input type="checkbox" name="sensitive" ${draft.sensitive?'checked':''}> This involves a medical, legal, financial, or other high-stakes decision.</label></details><fieldset class="modebox"><legend>Research method</legend><label class="radio" id="reuse-label" hidden><input type="radio" name="method" value="reuse"><span></span></label><label class="radio"><input type="radio" name="method" value="live" checked> Search the web</label><p class="hint">Tavily receives option names and public website hints. Workers AI may select relevant excerpts. Your files, budget and personal notes stay here.</p><label id="codebox">Private access code<input type="password" name="code" autocomplete="off" maxlength="500"></label><label class="radio"><input type="radio" name="method" value="documents"> Use my reviewed source text</label><p class="hint">Build a report from the details entered in step one. This uses no search credits.</p></fieldset><button class="button primary" id="run">Prepare report →</button><div id="progress" role="status"></div><p class="error" role="alert"></p></form></div>`
      );
    const form = main.querySelector('form'),
      els = form.elements,
      progress = form.querySelector('#progress');

    function sync() {
      draft.sensitive = els.sensitive.checked;
      for (const k of ['context', 'requirements', 'budget', 'profile']) draft[k] = els[k].value;
    }
    const localPreview = ['localhost', '127.0.0.1'].includes(location.hostname) &&
      new URLSearchParams(location.search).get('preview') === 'local';
    if (localPreview) {
      form.querySelector('[value=live]').disabled=true;
      form.querySelector('[value=live]').parentElement.append(' · available on the hosted Worker');
      els.method.value='documents';
    }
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
        reuse.querySelector('span').textContent = 'Reuse saved web sources from ' + cached.date.slice(0, 10) +
          ' · no credits';
        els.method.value = 'reuse';
      } else if (els.method.value === 'reuse') els.method.value = localPreview ? 'documents' : 'live';
      form.querySelector('#codebox').hidden = els.method.value !== 'live';
      main.querySelector('#criteria').textContent = 'Suggested criteria · ' + profiles[draft.profile].map(k => metrics[k]
        .label).join(', ');
      main.querySelector('#budget-basis').textContent = ['housing', 'service', 'transport'].includes(draft.profile) ?
        'Compared with monthly rent or monthly cost.' : 'Compared with the purchase price.';
    }
    els.profile.onchange = criteria;
    criteria();
    main.querySelector('#back').onclick = () => {
      if (!pending) {
        sync();
        first();
        focusTitle();
      }
    };
    form.onchange = () => {
      main.querySelector('#codebox').hidden = els.method.value !== 'live';
    };
    form.onsubmit = async e => {
      e.preventDefault();
      if (pending) return;
      sync();
      const error = form.querySelector('.error');
      error.textContent = '';
      progress.textContent = '';
      const live = els.method.value === 'live',
        code = els.code.value;
      els.code.value = '';
      if (live && !code) {
        error.textContent = 'Enter your access code for live research.';
        els.code.focus();
        return;
      }
      if (els.method.value === 'documents' && draft.options.some(o => !o.notes.trim())) {
        error.textContent = 'Add source text for each option in step one.';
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
              Authorization: 'Bearer ' + code
            },
            body: JSON.stringify({
              options,
              profile: draft.profile
            })
          });
          const raw = await readStream(resp, ev => {
            progress.textContent = ev.stage + (ev.total ? ' · ' + ev.done + '/' + ev.total + ' searches' : '');
          });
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
        progress.textContent = '';
      } finally {
        pending = false;
        for (const el of form.elements) el.disabled = false;
          if(localPreview)form.querySelector('[value=live]').disabled=true;
        const back = main.querySelector('#back');
        if (back) back.disabled = false;
      }
    };
  }
  first();
}
