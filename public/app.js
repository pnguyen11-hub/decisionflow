import { replayFindings } from './lib/observations.js';
import {
  html,
  main,
  mount,
  identity,
  focusTitle
} from './ui/view.js';
import {
  sample
} from './lib/demo.js';
import {
  defaultSettings
} from './lib/scoring.js';
import {
  saved, validReport
} from './lib/storage.js';
import {
  comparison
} from './ui/compare.js';
import {
  library
} from './ui/history.js';
import {
  renderReport
} from './ui/report.js';
import {archive} from './lib/demo.js';
if(document.querySelector('meta[name="df-private"]')?.content==='connected')
  main.querySelector('.intro').textContent='Compare public sources and your own notes. Research may miss prices, reviews or important details.';
let siteKey, pauseMessage;
const home = main.innerHTML;
let recovered;
let current = null,
  refreshDraft = null,
  focusSource = '',
  previous = '';

function route() {
  const [page = '', id = '', section = ''] = location.hash.slice(1).split('/');
  if (page === 'main') {
    main.focus();
    return;
  }
  const isExample=page==='demo'||page==='archive';
  const tab = isExample ? id || 'overview' : section || 'overview';
  if (page === 'new') {
    comparison((report, settings) => {
      current = {
        report,
        settings
      };
      location.hash = 'report/' + report.id;
    }, refreshDraft,siteKey,pauseMessage);
    refreshDraft = null;
  } else if (page === 'library') {
    current = null;
    library();
  } else if (isExample || page === 'report') {
    const base = isExample ? page : 'report/' + id;
    if (isExample && (!current || previous.split('/')[0] !== page)) {
      const report = page==='archive'?archive():sample();
      report.id = 'sample-' + crypto.randomUUID();
      current = {
        report,
        settings: defaultSettings(report)
      };
    }
    if (page === 'report' && current?.report.id !== id) {
      try {
        current = saved().find(x => x.report.id === id);
      } catch {
        current = null;
      }
    }
    if (!current && recovered?.id === id) current = {report:recovered, settings:defaultSettings(recovered)};
    if (!current) {
      identity('Report unavailable');
      mount(main,
        html`<div class="wrap page"><h1>Report unavailable.</h1><p>Unsaved reports close when the page reloads. Open a report saved in this browser.</p><a class="button primary" href="#library">Open library</a></div>`
        );
    } else renderReport(current.report, current.settings, tab, base, (next, source) => {
      focusSource = source;
      const dest = '#' + base + '/' + next;
      if (location.hash === dest) route();
      else location.hash = dest;
    }, r => {
      refreshDraft = {...r,userEvidence:current.settings.userEvidence,decisionLimits:{budget:current.settings.budget,limits:current.settings.limits}};
      location.hash = 'new';
    });
  } else {
    identity('Research workspace');
    main.innerHTML = home;
    if(siteKey)main.querySelector('.intro').textContent='Research two options while free search credits and AI capacity are available, or compare your own notes.';
    else if(pauseMessage)main.querySelector('.intro').textContent=pauseMessage+' Compare your own notes or explore a saved example.';
  }
  if (focusSource) {
    const el = document.getElementById('source-' + focusSource);
    focusSource = '';
    if (el) {
      el.focus();
      el.scrollIntoView({
        block: 'center'
      });
    }
  } else if (previous && (page === 'report' || isExample) && previous.split('/')[0] === page) {
    main.querySelector('.tabs [aria-current=page]')?.focus({
      preventScroll: true
    });
  } else if (previous || page) focusTitle();
  previous = location.hash.slice(1) || 'home';
}
document.querySelector('.skip').onclick = e => {
  e.preventDefault();
  main.focus();
};
// Recheck when entering the workspace, including after a previous report.
// Opening a saved example or the library does not wait on live availability.
let navigation=0;
async function navigate(){
  const sequence=++navigation;
  if(location.protocol==='https:'&&!document.querySelector('meta[name="df-private"]')&&
    ['', 'home','new'].includes(location.hash.slice(1).split('/')[0])){
    let status;
    try{
      status=await (await fetch('/api/health',{cache:'no-store',signal:AbortSignal.timeout(3000)})).json();
    }catch{}
    if(sequence!==navigation)return;
    siteKey=status?.liveResearch===true&&status.siteKey||undefined;
    pauseMessage=siteKey?undefined:status?.message||'Live research is currently unavailable.';
  }
  route();
}
async function start() {
  if(new URLSearchParams(location.search).get('from')==='presentation')
    document.getElementById('deck-return').hidden=false;
  if (document.querySelector('meta[name="df-private"]')?.content === 'recovered') {
    try {
      const response = await fetch('/api/recovered', {cache:'no-store'});
      if (!response.ok) throw Error();
      const report = await response.json();
      if (!validReport(report)) throw Error();
      report.findings = replayFindings(report.sources, report.findings);
      recovered = report;
      if (location.hash === '#recovered' || !location.hash) {
        history.replaceState(null, '', '#report/' + report.id);
      }
    } catch {
      mount(main, html`<div class="wrap page"><h1>Unable to open the recovered report.</h1><p>Choose the JSON report produced by DecisionFlow and reopen the private preview.</p></div>`);
      focusTitle();
      return;
    }
  }
  window.addEventListener('hashchange', navigate);
  await navigate();
}
start();
