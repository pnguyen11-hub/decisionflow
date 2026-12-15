import {aiBudget} from '../lib/ai-budget.js';
import {decisionPlan} from '../lib/decision-plan.js';
import { researchInterests, searchPlan, planInterests, purchaseProfiles, purchaseConditions, purchaseTarget } from '../lib/research-plan.js';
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
  profileFor, profileForContext, typeFor, metrics,
  profileLabels,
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
  defaultSettings
} from '../lib/scoring.js';
const allowanceBox = html`<details class="preferences"><summary>Private testing allowance</summary><button class="quiet" type="button" data-check-allowance>Check remaining allowance</button><div data-allowance role="status"></div></details>`;
const empty = () => ({
  name: '',
  url: '',
  notes: '',
  filename: '',
  published: ''
});
export function comparison(onReport, old,siteKey,pauseMessage) {
  const operator=document.querySelector('meta[name="df-operator"]')?.content==='yes';
  const privateState=document.querySelector('meta[name="df-private"]')?.content ||
    (['127.0.0.1','localhost'].includes(location.hostname) && new URLSearchParams(location.search).get('preview')==='local' ? 'restart':'');
  const web=!!siteKey&&!privateState;
  let demo=!privateState&&!web;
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
        url:old.userEvidence?.[o.id]?.url||o.url||'',
        notes: old.userEvidence?.[o.id]?.notes||src?.excerpt || '',
        filename: src?.title || '',
        published: src?.published || ''
      };
    }) : [empty(), empty()],
    context: old?.context || '',
    requirements: old?.requirements || '',
    profile: old?.profile || '',
    sensitive: old?.highStakes || false,
    budget: old?.decisionLimits?.budget??'',
    limits: old?.decisionLimits?.limits||{},
    purchaseTarget:Object.fromEntries(Object.entries(old?.decisionLimits?.limits||{}).filter(([k,v])=>['ram','ssd'].includes(k)&&v.operator==='min').map(([k,v])=>[k,v.value])),
    purchaseCondition: purchaseConditions.includes(old?.insightInterests?.purchaseCondition)?old.insightInterests.purchaseCondition:'any',
    situation:old?.decisionPlan?.situation||"",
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
      html`<div class="wrap narrow page">${preamble(1,'What are your options?',demo?(pauseMessage?pauseMessage+' ':'')+'Enter names and add source text if you have it. Links are saved only. You can try costs and priorities in the report.':'Enter two names. You can research public sources or compare your own notes.')}<form id="options"><div class="optionlist">${draft.options.map((o,i)=>html`<fieldset class="optionbox" data-index="${i}"><legend>Option ${String.fromCharCode(65+i)}</legend>${draft.options.length>2?html`<button class="quiet remove" type="button" data-remove="${i}">Remove</button>`:''}<label>Name or website<input name="name" maxlength="1800" value="${o.name}" placeholder="${i===0?'e.g. MacBook Air 13-inch M4':'e.g. MacBook Pro 14-inch M4'}"></label><details ${o.url||o.notes?'open':''}><summary>Optional sources · link, screenshot, or PDF</summary><label>Public website<input name="url" type="url" value="${o.url}" placeholder="https://"></label><label>Document or screenshot<input name="file" type="file" accept="application/pdf,image/png,image/jpeg"></label><small>English PNG or JPEG, or a text PDF. Up to 5 MB. Files are read in your browser.</small><label>Review or enter source text<textarea name="notes" rows="3" maxlength="2400" placeholder="Check the option, units and figures before continuing.">${o.notes}</textarea></label><label>Source date, if shown<input type="date" name="published" max="${new Date().toISOString().slice(0,10)}" value="${o.published}"></label><small role="status" class="filemsg">${o.filename}</small></details></fieldset>`)}</div><div class="actions spread">${draft.options.length<4?html`<button class="quiet" id="add" type="button">＋ Add option</button>`:''}<button class="button primary" type="submit">Review priorities →</button></div><p class="error" role="alert"></p></form>${operator&&privateState==='connected'?allowanceBox:''}</div>`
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
        if(web)demo=options.length!==2;
        draft.profile = profileForContext(options.map(o => o.name),draft.context);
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
      html`<div class="wrap narrow page">${preamble(2,'What matters to you?','Use preferences for goals like value for money. Only put limits you must meet under deal-breakers.')}<button id="back" class="quiet">← Edit options</button><div class="optionchips">${options.map(o=>html`<span>${o.name}</span>`)}</div>${options.some(o=>ambiguous(o.name))?html`<p class="notice">Add the MacBook display size and chip for an exact match. Research skips models that are still unclear.</p>`:''}<form><label>Decision type<select name="profile">${Object.keys(profileLabels).map(k=>html`<option value="${k}" ${k===draft.profile?'selected':''}>${profileLabels[k]}</option>`)}</select></label><p class="hint" id="criteria"></p><details class="preferences"><summary>Adjust suggested research priorities <small>Optional</small></summary><div id="suggestion-controls"></div><small>These priorities guide your comparison. You can add other personal priorities and strict limits in your report.</small></details><div id="purchase-condition"><label>Purchase decision (optional)<select name="situation">${[['','Use my description'],['buy','Buying'],['upgrade','Considering an upgrade'],['keep','Keeping what I own or replacing it']].map(([id,label])=>html`<option value="${id}" ${draft.situation===id?'selected':''}>${label}</option>`)}</select></label><label>Purchase condition<select name="purchaseCondition">${[['any','Any matching condition (no preference)'],['new','New only'],['refurbished','Refurbished only'],['used','Used / pre-owned only']].map(([value,label])=>html`<option value="${value}" ${draft.purchaseCondition===value?'selected':''}>${label}</option>`)}</select></label><small>Prices are for matching configurations and conditions in the U.S. market (USD). No inferred location or private notes are shared.</small></div><details class="preferences" ${draft.context||draft.requirements?'open':''}><summary>Personal goals and limits <small>Optional</small></summary><label>Intended use, preferences and research instructions<textarea name="context" rows="2" maxlength="600">${draft.context}</textarea></label><label>Deal-breakers only (each option must pass)<textarea name="requirements" rows="2" maxlength="350">${draft.requirements}</textarea></label><label>Maximum budget (USD)<input name="budget" type="number" min="0" max="10000000" step=".01" value="${draft.budget}"></label><small id="budget-basis"></small><div id="hardware-target"><label>Minimum RAM (GB)<input name="minimumRam" type="number" min="1" max="512" step="1" value="${draft.purchaseTarget.ram??''}"></label><label>Minimum SSD storage (GB)<input name="minimumSSD" type="number" min="1" max="16000" step="1" value="${draft.purchaseTarget.ssd??''}"></label><small>${demo?'Use these limits to check your options.':'Only hardware sizes are shared with search. Your budget stays here.'}</small></div><label class="check"><input type="checkbox" name="sensitive" ${draft.sensitive?'checked':''}> This involves a medical, legal, financial, or other high-stakes decision.</label></details>${demo?html`<p>${web?'Live research supports two options.':pauseMessage||'Live research is paused.'} Choose Build comparison to use your notes and assumptions, or open the <a href="#archive">saved phone demo</a>. Files and notes stay in this browser. Saved reports may be visible to others using this browser profile.</p><input type="hidden" name="method" value="documents"><input type="hidden" name="code">`:html`<fieldset class="modebox"><legend>${operator?'Research method':'Research and privacy'}</legend><label class="radio" id="reuse-label" hidden><input type="radio" name="method" value="reuse"><span></span></label><label class="radio"><input type="radio" name="method" value="live" checked> Automatic web research</label><p class="hint">Tavily receives option names, public website hints, selected purchase condition, requested hardware sizes and broad research topics. Workers AI checks public source text. Your files, budget and personal notes stay here.</p><div ${operator?'':'hidden'}><label class="radio"><input type="radio" name="method" value="replay"> Rebuild from saved searches · zero provider calls</label><label class="radio"><input type="radio" name="method" value="retry-analysis"> Retry Workers AI with saved searches · zero Tavily credits</label></div><label id="codebox">Private access code<input type="password" name="code" autocomplete="off" maxlength="500"></label>${web||draft.options.some(o=>o.notes.trim())?html`<label class="radio"><input type="radio" name="method" value="documents"> Compare manually without searching</label><p class="hint">Build a report from the notes you added. This uses no search credits.</p>`:''}</fieldset>`}<p id="estimate" aria-live="polite"></p><button type="button" class="button primary" id="run">${demo?'Build comparison →':'Research these options →'}</button><div id="progress" role="status"></div><p class="error" role="alert"></p></form>${operator&&privateState==='connected'?allowanceBox:''}</div>`
      );
    wireAllowance();
    const form = main.querySelector('form'),
      els = form.elements,
      progress = form.querySelector('#progress');

    function sync() {
      draft.sensitive = els.sensitive.checked;
      for (const k of ['context', 'requirements', 'budget', 'profile','purchaseCondition','situation']) draft[k] = els[k].value;
      draft.purchaseTarget=purchaseTarget({ram:Number(els.minimumRam.value),ssd:Number(els.minimumSSD.value)},draft.profile);
      for(const k of ['ram','ssd'])if(draft.profile==='laptop'&&draft.limits[k]?.operator==='min'&&!draft.purchaseTarget[k])delete draft.limits[k];
    }
    const detected = profileFor(options.map(o=>o.name));
    const fixedProfile=detected!=='general'||new Set(options.map(o=>typeFor(o.name)).filter(t=>t!=='general')).size>1;
    els.profile.disabled=fixedProfile;
    if(localMessage)form.querySelector('.error').textContent=localMessage;
    let cached, manualProfile=false;
    function suggestions(){
      const limits={};
      for(const key of ['ram','ssd']){
        const input=key==='ram'?els.minimumRam:els.minimumSSD;
        if(els.profile.value==='laptop'&&input.value)limits[key]={operator:'min',value:Number(input.value)};
      }
      return decisionPlan({options,profile:els.profile.value,context:els.context.value,
        requirements:els.requirements.value,situation:els.situation.value,
        decisionLimits:{budget:els.budget.value===''?null:Number(els.budget.value),limits}},draft.weights);
    }
    function updateSuggestions(renderControls=true){
      const plan=suggestions();
      const sorted=[...plan.factors].sort((a,b)=>b.weight-a.weight);
      if(renderControls){
        mount(form.querySelector('#suggestion-controls'),html`
          <small>These are suggestions. 0 removes a priority. At 4 or 5, missing evidence can block a ranking. A comparable measurement can count in its own units. Personal judgments need your ratings.</small>
          ${sorted.map(f=>html`<div class="control"><label for="suggested-weight-${f.key}">${f.label} <output id="suggested-${f.key}">${f.weight}</output></label><input id="suggested-weight-${f.key}" type="range" min="0" max="5" step="1" value="${f.weight}" data-suggested-weight="${f.key}" data-factor="${f.id}"><small>${f.pending?'Pending · ':''}${f.kind} · ${f.evidence}</small></div>`)}
          ${plan.checks.map(c=>html`<p><b>${c.label}</b> · ${c.evidence}</p>`)}`);
      }
      const active=sorted.filter(f=>f.weight>0);
      const labels=active.slice(0,5).map(f=>f.label);
      form.querySelector('#criteria').textContent=[plan.summary,...plan.checks.map(c=>c.label),labels.length?'Suggested priorities · '+labels.join(', ')+(active.length>5?' and '+(active.length-5)+' more':''):'No active preferences'].filter(Boolean).join('. ');
      form.querySelector('#budget-basis').textContent=plan.mixed.combinedCosts?'Compared with the confirmed total cost over your time horizon (set in What-if analysis).': ['housing','service','transport'].includes(els.profile.value)?'Compared with monthly rent or monthly cost.':'Compared with the purchase price.';
    }

    function criteria() {
      sync();
      form.querySelector('#purchase-condition').hidden=!purchaseProfiles.has(draft.profile);
      form.querySelector('#hardware-target').hidden=draft.profile!=='laptop';
      cached = null;
      if(demo)return updateSuggestions();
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
      form.querySelector('#codebox').hidden = web || Boolean(privateState) || !['live','replay','retry-analysis'].includes(els.method.value);
      updateSuggestions();
    }
    function selectedInterests(){
      const result=researchInterests([els.context.value,els.requirements.value].join(' '),els.budget.value);
      result.essentialPrice=els.budget.value!=='';
      result.purchaseTarget=purchaseTarget({ram:Number(els.minimumRam.value),ssd:Number(els.minimumSSD.value)},els.profile.value);
      if(purchaseProfiles.has(els.profile.value)){
        result.purchaseCondition=els.purchaseCondition.value;
        if(result.purchaseCondition!=='any')result.price=true;
      }
      return planInterests(suggestions(),result,els.profile.value);
    }
    let widget;
    if(web&&!demo){
      const notice=document.createElement('div');
      notice.innerHTML='<p>Research pauses if the monthly search credits or daily AI budget cannot cover a full comparison. One comparison runs at a time. To prevent abuse, we allow two starts per network in ten minutes and three site-wide in each ten-minute window. Public search results may be cached for seven days. Avoid private details. Cloudflare checks for abuse. <a href="#archive">Explore saved evidence</a></p><label><input type="checkbox" name="adult"> I am 18 or older and agree to <a href="https://help.tavily.com/articles/5880393096-permitted-use-customer-applications" target="_blank" rel="noopener noreferrer">Tavily’s use rules</a>.</label><div id="check"></div>';
      form.querySelector('#estimate').before(notice);
    }
    function estimate() {
      if(web&&!demo)form.querySelector('#run').textContent=els.method.value==='live'?'Research these options →':'Build comparison →';
      const n = searchPlan(options, els.profile.value, selectedInterests()).length;
      const budget=aiBudget(options.length,els.method.value==='live');
      if(!operator){
        form.querySelector('#estimate').textContent=els.method.value==='live'&&!localMessage?'Free research · up to '+n+' search and extraction credits and '+budget.calls+' AI calls. We check capacity when you click Research.':'No live research needed.';
        return;
      }
      form.querySelector('#estimate').textContent = privateState === 'recovered' ? 'Maximum usage is 0 Tavily credits and 0 Workers AI calls, including readiness.' : els.method.value === 'live' && n ? 'Maximum cost for this run: ' + n + ' Tavily credits (basic searches and at most one selective basic Extract batch within the same limit) and '+budget.calls+' Workers AI calls at most (readiness, two evidence stages, one interpretation). Estimated conservative ceiling: '+budget.neurons+' Neurons. Cached stages can lower this.' : els.method.value==='retry-analysis' ? 'Maximum cost: 0 Tavily credits and '+budget.calls+' Workers AI calls (estimated ceiling '+budget.neurons+' Neurons). Completed stages are reused.' : 'Maximum cost: 0 credits and 0 AI calls.';
    }
    els.profile.onchange = () => { manualProfile=true; criteria(); estimate(); };
    criteria();
    estimate();
    main.querySelector('#back').onclick = () => {
      if (!pending) {
        sync();
        first();
        focusTitle();
      }
    };
    form.oninput=e=>{
      if(e.target.dataset.suggestedWeight){
        const key=e.target.dataset.suggestedWeight;draft.weights[e.target.dataset.factor]=Number(e.target.value);
        form.querySelector('#suggested-'+key).value=e.target.value;updateSuggestions(false);
      }
      if([els.budget,els.requirements,els.minimumRam,els.minimumSSD,els.situation].includes(e.target))updateSuggestions();
      if(e.target===els.context){
        const inferred=profileForContext(options.map(o=>o.name),els.context.value);
        if(!manualProfile&&!fixedProfile&&els.profile.value!==inferred){
          els.profile.value=inferred;criteria();
        }else updateSuggestions();
      }
      estimate();
    };
    form.onchange = () => {
      estimate();
      if(!demo)main.querySelector('#codebox').hidden = web || Boolean(privateState) || !['live','replay','retry-analysis'].includes(els.method.value);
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
      if(demo&&live)return;
      if (live && localMessage) {error.textContent=localMessage;return;}
      if (live && !web && !privateState && !code) {
        error.textContent = 'Enter your access code for live research.';
        els.code.focus();
        return;
      }
      if(web&&live&&!els.adult.checked){error.textContent='Confirm the use rules or choose manual comparison.';return;}
      pending = true;
      for (const el of form.elements) el.disabled = true;
      main.querySelector('#back').disabled = true;
      try {
        let report;
        if (live) {
          progress.textContent = web?'Checking browser security…':'Checking access and shared allowance…';
          let token;
          if(web){
            token=await new Promise((resolve,reject)=>{
              const fail=()=>{clearTimeout(timer);reject(Error('Security check unavailable. Allow Cloudflare challenges and reload the page.'));};
              const timer=setTimeout(fail,90000);
              const render=()=>{
                if(!pending||!form.isConnected)return fail();
                try{
                  widget=window.turnstile.render(form.querySelector('#check'),{
                    sitekey:siteKey,action:'research','response-field':false,retry:'never','refresh-expired':'never',
                    callback:t=>{clearTimeout(timer);resolve(t);},'error-callback':fail,'timeout-callback':fail
                  });
                }catch{fail();}
              };
              if(window.turnstile)return render();
              const script=document.createElement('script');
              script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
              script.onload=render;script.onerror=fail;document.head.append(script);
            });
            if(!form.isConnected)return;
          }
          progress.textContent='Checking the research allowance…';
          const resp = await fetch('/api/research', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(web?{'X-Turnstile':token}:!privateState ? {Authorization:'Bearer '+code} : {})
            },
            body: JSON.stringify({
              action: researchAction, requestId: crypto.randomUUID(), options,
              interests:selectedInterests(), profile: draft.profile
            })
          });
          const raw = await readStream(resp, ev => {
            progress.textContent = operator?ev.stage + (ev.total ? ' · ' + ev.done + '/' + ev.total + ' searches' : ''):'Checking sources and comparing your options…';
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
        const {weights,customPriorities,situation,summary,factors,checks}=suggestions();
        report.decisionPlan={situation,summary,factors,checks};
        const settings = {...defaultSettings(report),weights,customPriorities};
        if (draft.budget !== '') settings.budget = Number(draft.budget);
        if (form.isConnected) onReport(report, settings);
      } catch (err) {
        error.textContent = !operator&&/neuron|workers ai|tavily|allowance|launcher|HTTP|API key/i.test(err.message)?'Research is paused. Ask the host to check the free allowance, or use saved evidence.':err.message;
        if(web&&live){
          const safe=/^(Live research is paused|Several comparisons|This request has already|Another comparison|Security check unavailable|The browser security|The free search balance|The research allowance or cache|AI readiness failed|Research stopped during|The research service|Check your comparison input)/;
          const message=safe.test(err.message)?err.message:'The connection ended before the report was ready. Some usage may count.';
          error.textContent=message+' You can choose manual comparison or explore the saved report above.';
        }
        if (err.allowance) {
          const out = main.querySelector('[data-allowance]');
          if (out) {
            out.closest('details').open = true;
            mount(out, allowanceView(err.allowance));
          }
        }
        progress.textContent = '';
      } finally {
        if(widget!==undefined){window.turnstile.remove(widget);widget=undefined;}
        pending = false;
        for (const el of form.elements) el.disabled = false;
        els.profile.disabled=fixedProfile;
        const back = main.querySelector('#back');
        if (back) back.disabled = false;
      }
    };
  }
  first();
}
