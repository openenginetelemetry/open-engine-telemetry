// Finds a reading as you type. The page lists them all without it.
const list = document.getElementById('list'), rows = [...list.querySelectorAll('.reading')], rest = [...document.querySelectorAll('.names')];
const find = document.getElementById('find'), bar = find.closest('.search'), jump = document.querySelector('.jump');
find.addEventListener('input', () => {
  const words = find.value.trim().toLowerCase().split(/\s+/);
  for (const r of rows) r.hidden = !words.every((w) => r.dataset.find.includes(w));
  for (const s of list.children) s.hidden = !s.querySelector('.reading:not([hidden])');
  for (const s of [jump, ...rest]) s.hidden = Boolean(words[0]);
  const found = rows.filter((r) => !r.hidden).length;
  document.getElementById('found').textContent = !words[0] ? '' : found ? `${found} ${found === 1 ? 'reading' : 'readings'}` : 'No standard name for that yet. Use one under your own domain.';
  // From further down the page, the matches are above.
  if (bar.offsetTop > list.offsetTop) list.scrollIntoView();
});
