(() => {
  const storageKey = 'focusQuoteTheme';
  const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');

  function savedTheme() {
    try {
      const value = localStorage.getItem(storageKey);
      return value === 'light' || value === 'dark' ? value : null;
    } catch {
      return null;
    }
  }

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    const button = document.querySelector('#theme-toggle');
    if (!button) return;
    const next = theme === 'dark' ? '浅色' : '深色';
    button.textContent = next;
    button.title = `切换到${next}模式`;
    button.setAttribute('aria-label', button.title);
  }

  function syncTheme() {
    applyTheme(savedTheme() || (systemTheme.matches ? 'dark' : 'light'));
  }

  syncTheme();
  document.addEventListener('DOMContentLoaded', () => {
    const button = document.querySelector('#theme-toggle');
    button.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(storageKey, next); } catch { /* Keep this tab's choice. */ }
      applyTheme(next);
    });
    syncTheme();
  });
  systemTheme.addEventListener('change', () => {
    if (!savedTheme()) syncTheme();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === storageKey) syncTheme();
  });
})();
