import { html } from './view.js';

const time = value => new Date(value).toLocaleString(undefined, {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
});

export function allowanceView(allowance) {
  return html`${!allowance.tavily && allowance.month ? html`<p>No recent Tavily account balance is available. It is checked when you authorize a search.</p>` : ''}<ul class="notes">${Object.values(allowance).map(item =>
    html`<li><b>${item.label}</b> · ${item.remaining} of ${item.limit} left.
    ${item.checkedAt ? 'Checked '+time(item.checkedAt)+'. ' : ''}${item.resetAt ? 'Resets ' + time(item.resetAt) + '.' :
      'Resets on the first of each month.'}${item.note ? ' '+item.note : ''}</li>`)}</ul>`;
}
