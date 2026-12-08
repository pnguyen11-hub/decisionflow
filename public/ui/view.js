class SafeMarkup {
  constructor(value) {
    this.value = value;
  }
}
const escape = s => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
})[c]);

function content(v) {
  return v instanceof SafeMarkup ? v.value : Array.isArray(v) ? v.map(content).join('') : escape(v);
}
export const html = (strings, ...values) => new SafeMarkup(strings.reduce((s, t, i) => s + t + (i < values.length ? content(
  values[i]) : ''), ''));
export const mount = (el, template) => {
  el.innerHTML = template.value;
};
export const money = n => new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2
}).format(n);
export const number = n => new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 2
}).format(n);
export const prettyDate = s => new Date(s).toLocaleDateString('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric'
});
export const announce = s => {
  document.querySelector('#announce').textContent = s;
};
export const main = document.querySelector('#main');
export function identity(title) {
  document.title = title + ' · DecisionFlow';
}
export function focusTitle() {
  const h = main.querySelector('h1');
  if (h) {
    h.tabIndex = -1;
    h.focus({
      preventScroll: true
    });
  }
  window.scrollTo(0, 0);
}
