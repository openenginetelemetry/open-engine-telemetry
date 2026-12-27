// Finds a reading as you type. The page lists them all without it.
const list = document.getElementById('list'), rows = [...list.querySelectorAll('.reading')];
document.getElementById('find').addEventListener('input', (e) => {
  const words = e.target.value.trim().toLowerCase();
  for (const r of rows) r.hidden = !r.dataset.find.includes(words);
  for (const s of list.children) s.hidden = !s.querySelector('.reading:not([hidden])');
  document.getElementById('none').textContent = rows.some((r) => !r.hidden) ? '' : 'No standard name for that yet. Use one under your own domain.';
});
