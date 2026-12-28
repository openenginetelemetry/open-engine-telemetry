// Light or dark: the device's setting, until someone picks the other. Loaded in the head, so a page never shows in the wrong one first.
{
  const root = document.documentElement, dark = matchMedia('(prefers-color-scheme: dark)');
  const apply = () => { try { root.dataset.theme = localStorage.getItem('theme') ?? ''; } catch { /* Storage is off. The switch still works for this page. */ } };
  apply();
  // A page the Back button brings back, and other open tabs.
  addEventListener('pageshow', apply);
  addEventListener('storage', apply);
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.theme')) return;
    const device = dark.matches ? 'dark' : 'light', next = (root.dataset.theme || device) === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next === device ? '' : next;
    try { if (next === device) localStorage.removeItem('theme'); else localStorage.setItem('theme', next); } catch { /* As above. */ }
  });
}
