import { html } from './view.js';

const time = value => new Date(value).toLocaleString(undefined, {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
});

export function allowanceView(allowance) {
  return html`<ul class="notes">${Object.values(allowance).map(item =>
    html`<li><b>${item.label}</b> · ${item.remaining} of ${item.limit} left.
    ${item.resetAt ? 'Resets ' + time(item.resetAt) + '.' :
      'Checked ' + time(item.checkedAt) + '. Resets on the first of each month.'}</li>`)}</ul>`;
}
