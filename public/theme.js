(() => {
  const values = ['system', 'light', 'dark'];
  let choice = 'system';
  try {
    choice = localStorage.getItem('df-theme') || 'system';
  } catch {}

  function apply() {
    document.documentElement.dataset.theme = choice;
    const b = document.getElementById('theme');
    if (b) {
      const label = 'Appearance: ' + choice + '. Change to ' + values[(values.indexOf(choice) + 1) % 3] + '.';
      b.setAttribute('aria-label', label);
      b.title = label;
      b.firstElementChild.textContent = ({
        system: '◐',
        light: '☼',
        dark: '☾'
      })[choice];
    }
  }
  if (!values.includes(choice)) choice = 'system';
  apply();
  document.addEventListener('DOMContentLoaded', () => {
    apply();
    document.getElementById('theme').onclick = () => {
      choice = values[(values.indexOf(choice) + 1) % 3];
      try {
        localStorage.setItem('df-theme', choice);
      } catch {}
      apply();
      document.getElementById('announce').textContent = 'Appearance set to ' + choice;
    };
  });
})();
