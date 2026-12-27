// The specification's contents: opens them on a small screen, and marks the section you're in. They're a plain list without it.
const toc = document.querySelector('.toc'), button = toc.querySelector('button'), list = toc.querySelector('div');
const links = new Map([...list.querySelectorAll('a')].map((a) => [a.hash.slice(1), a]));
const heads = [...links.keys()].map((id) => document.getElementById(id));
const open = (on) => { toc.classList.toggle('open', on); button.setAttribute('aria-expanded', on); };

button.addEventListener('click', () => { open(!toc.classList.contains('open')); show(); });
list.addEventListener('click', (e) => { if (e.target.closest('a')) open(false); });
document.addEventListener('click', (e) => { if (!toc.contains(e.target)) open(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && toc.classList.contains('open')) { open(false); button.focus(); } });

let here = null, waiting = false;
/** Keeps the marked section in sight, by moving the list and never the page. */
function show() {
  if (!here) return;
  const a = here.getBoundingClientRect(), l = list.getBoundingClientRect();
  if (a.top < l.top || a.bottom > l.bottom) list.scrollTop += a.top - l.top - l.height / 3;
}
function mark() {
  waiting = false;
  let now = null;
  for (const h of heads) { if (h.getBoundingClientRect().top > 120) break; now = links.get(h.id); }
  if (now === here) return;
  here?.removeAttribute('aria-current');
  here = now;
  here?.setAttribute('aria-current', 'true');
  button.querySelector('span').textContent = here?.textContent ?? '';
  show();
}
addEventListener('scroll', () => { if (!waiting) { waiting = true; requestAnimationFrame(mark); } }, { passive: true });
mark();
