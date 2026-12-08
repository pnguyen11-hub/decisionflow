import {
  saved,
  remove,
  save
} from '../lib/storage.js';
import {
  main,
  html,
  mount,
  identity,
  prettyDate,
  announce
} from './view.js';
export function library() {
  identity('Saved reports');
  let items = [];
  let error = '';
  try {
    items = saved();
  } catch {
    error = 'Browser storage is unavailable.';
  }
  mount(main,
    html`<div class="wrap page"><p class="eyebrow">Research library</p><h1>Saved reports.</h1><p class="lede">Reports stay in this browser. Clearing browser data removes them.</p><label class="searchbox">Find a report<input id="find" type="search" placeholder="Search by title or option"></label><p role="status" id="lib-status">${error}</p><div id="list"></div><a class="button primary" href="#new">Start a comparison ↗</a></div>`
    );
  const list = main.querySelector('#list'),
    search = main.querySelector('#find');

  function draw() {
    const found = items.filter(x => [x.report.title, ...x.report.options.map(o => o.name)].join(' ').toLowerCase().includes(
      search.value.toLowerCase()));
    const row = ({report, updated}) => html`
      <article class="historyrow">
        <div>
          <small>${report.mode === 'demo' ? 'Sample report' : report.mode === 'documents' ? 'Document comparison' : 'Research report'} · ${prettyDate(updated)}</small>
          <h2><a href="#report/${report.id}">${report.title}</a></h2>
        </div>
        <div class="actions">
          <button class="quiet" data-rename="${report.id}">Rename</button>
          <button class="quiet" data-delete="${report.id}">Delete</button>
        </div>
      </article>`;
    const empty = html`<div class="empty">
      <h2>${items.length ? 'No matches' : 'Your library is empty.'}</h2>
      <p>${items.length ? 'Try another title or option.' : 'Save a comparison from its report page to find it here.'}</p>
    </div>`;
    mount(list, html`${found.length ? found.map(row) : empty}`);
  }
    search.oninput = draw;
    draw();
    list.onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      const id = b.dataset.rename || b.dataset.delete,
        x = items.find(i => i.report.id === id);
      try {
        if (b.dataset.rename) {
          const name = prompt('Report name', x.report.title)?.trim().slice(0, 120);
          if (!name) return;
          x.report.title = name;
          save(x.report, x.settings);
        } else {
          if (!confirm('Delete ' + x.report.title + ' from this browser?')) return;
          remove(id);
          items = items.filter(i => i !== x);
        }
        draw();
        search.focus();
        announce('Library updated.');
      } catch (err) {
        main.querySelector('#lib-status').textContent = err.message;
      }
    };
  }
