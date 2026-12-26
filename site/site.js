// The home page: one made-up engine as sensor signals, a log and gauges, the choice of what you're making, and the sensor search. The page reads without it.
import { json } from './json.js';

const $ = (id) => document.getElementById(id);

// ---- A made-up engine: idle, a steady cruise, a pull, and coasting down, every 20 seconds. ----

const STEPS = [[0, 750, 40, 0.95], [3, 760, 41, 0.94], [5, 2000, 55, 1.0], [9, 2300, 50, 1.03], [10, 2700, 96, 0.9], [14, 5100, 97, 0.86], [15, 4700, 28, 1.08], [18, 1200, 32, 1.02], [20, 750, 40, 0.95]];
const engine = (sec) => {
  const t = sec % 20, i = STEPS.findIndex((p) => p[0] > t), [a, b] = [STEPS[i - 1], STEPS[i]];
  let k = (t - a[0]) / (b[0] - a[0]);
  k = k * k * (3 - 2 * k);
  const mix = (n) => a[n] + (b[n] - a[n]) * k, shake = Math.sin(sec * 23) + Math.sin(sec * 37);
  return { rpm: Math.round(mix(1) + shake * 6), map: +(mix(2) + shake * 0.3).toFixed(1), lambda: +(mix(3) + shake * 0.004).toFixed(3) };
};
/** Sample n of the log, five a second. */
const sample = (n) => { const s = engine(n / 5); return [1, n * 200, s.rpm, s.map, s.lambda]; };

// ---- What the sensors send: the last four seconds of each. ----

const SPAN = 4, WIDE = 200;
/** How far the engine has turned in one 20 s round, every 10 ms, so the tach's pulses never jump. */
const turned = [0];
for (let i = 1; i <= 2000; i++) turned[i] = turned[i - 1] + engine(i / 100).rpm / 6000;
const turns = (sec) => {
  const at = (((sec % 20) + 20) % 20) * 100, i = Math.floor(at);
  return Math.floor(sec / 20) * turned[2000] + turned[i] + ((turned[i + 1] ?? turned[i]) - turned[i]) * (at - i);
};
// Each is 0 at the bottom to 1 at the top. Real pulses would be too close together to see, so there are fewer.
const SIGNALS = [(sec) => ((turns(sec) / 12) % 1 < 0.35 ? 1 : 0), (sec) => 1 - (engine(sec).map - 25) / 78, (sec) => (engine(sec).lambda - 0.82) / 0.3];
const traces = [...$('traces').children].map((row, i) => {
  row.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 ${WIDE} 30" preserveAspectRatio="none" aria-hidden="true"><path/></svg><i></i>`);
  return { of: SIGNALS[i], square: i === 0, path: row.querySelector('path'), dot: row.lastChild };
});
const signals = () => {
  for (const { of, square, path, dot } of traces) {
    let d = '', y;
    for (let x = 0; x <= WIDE; x += square ? 0.5 : 2) {
      const next = (28 - 26 * of(sec - SPAN * (1 - x / WIDE))).toFixed(1);
      if (!d) d = `M0 ${next}`; else if (!square) d += `L${x} ${next}`; else if (next !== y) d += `H${x}V${next}`;
      y = next;
    }
    path.setAttribute('d', `${d}H${WIDE}`);
    dot.style.top = `${7 + (y / 30) * 34}px`;
  }
};

// ---- Gauges. Each is drawn four ways in a 200 by 200 box, and one shows. ----

const DIALS = [
  { min: 0, max: 60, step: 10, times: '× 100', of: (s) => s.rpm / 100, text: (v) => Math.round(v * 100) },
  { min: 0, max: 30, step: 5, of: (s) => Math.max(0, (101.3 - s.map) / 3.386), text: (v) => v.toFixed(1) },
  { min: 10, max: 18, step: 2, of: (s) => s.lambda * 14.7, text: (v) => v.toFixed(1) },
];
/** How far round its scale a reading is, 0 to 1. */
const part = (d, v) => (Math.min(d.max, Math.max(d.min, v)) - d.min) / (d.max - d.min);
/** Marks and numbers along a sweep of `degrees` about 100,`cy`. */
const scale = (d, cy, degrees, outer, big, small, numbers) => {
  const at = (deg, r) => { const a = (deg * Math.PI) / 180; return [100 + r * Math.sin(a), cy - r * Math.cos(a)].map((n) => n.toFixed(1)); };
  let [thin, thick, text] = ['', '', ''];
  const n = ((d.max - d.min) / d.step) * 5;
  for (let k = 0; k <= n; k++) {
    const deg = degrees * (k / n - 0.5), main = k % 5 === 0, mark = `M${at(deg, outer)}L${at(deg, main ? big : small)}`;
    if (main) { thick += mark; const [x, y] = at(deg, numbers); text += label(x, y, 8.4, d.min + (k / 5) * d.step); } else thin += mark;
  }
  return { marks: (ink) => `<path d="${thin}" stroke="${ink}" stroke-width="1.2"/><path d="${thick}" stroke="${ink}" stroke-width="3"/>`, text };
};
const label = (x, y, size, text, more = '') => `<span ${more} style="left:${x / 2}%;top:${y / 2}%;font-size:${size}cqw">${text}</span>`;
const svg = (inner) => `<svg viewBox="0 0 200 200" fill="none" aria-hidden="true">${inner}</svg>`;
const value = (y, size) => label(100, y, size, '', 'class="val"');
const ARC = 'M43.4 156.6A80 80 0 1 1 156.6 156.6', ARC_LENGTH = 377, BARS = 24;
const bars = (from, to) => Array.from({ length: to - from }, (_, i) => `M${(20 + (from + i) * 6.7).toFixed(1)} 112h4.6v20h-4.6z`).join('');
const turn = (el, deg, cy) => el.setAttribute('transform', `rotate(${deg.toFixed(1)} 100 ${cy})`);

const FACES = [
  { // Chrome
    draw(d) {
      const s = scale(d, 100, 270, 82, 70, 76, 57);
      return `${svg(`<circle cx="102" cy="104" r="95" fill="var(--panel)"/><circle cx="100" cy="100" r="96" fill="var(--rim)"/><path d="M32.1 167.9A96 96 0 0 0 167.9 32.1L162.9 37.1A89 89 0 0 1 37.1 162.9Z" fill="var(--rim-low)"/><circle cx="100" cy="100" r="89" fill="#2d2e31"/><circle cx="100" cy="100" r="86" fill="var(--dial)"/>${s.marks('var(--dial-ink)')}`)}
<div style="color:var(--dial-ink)">${s.text}${label(100, 132, 7, d.times ?? '')}${value(164, 13)}</div>
${svg('<path class="move" d="M97.4 118L98.8 30L100 24L101.2 30L102.6 118Z" fill="var(--needle)"/><circle cx="100" cy="100" r="9" fill="#2d2e31"/><circle cx="98" cy="98" r="3" fill="var(--rim-low)"/>')}`;
    },
    move: (el, k) => turn(el.querySelector('.move'), 270 * (k - 0.5), 100),
  },
  { // Sixties: a sweep from a pivot low on the face
    draw(d) {
      const s = scale(d, 158, 100, 108, 97, 102, 84);
      return `${svg(`<rect x="6" y="32" width="192" height="142" rx="16" fill="var(--panel)"/><rect x="4" y="28" width="192" height="142" rx="16" fill="var(--rim)"/><path d="M4 120V154A16 16 0 0 0 20 170H180A16 16 0 0 0 196 154V120Z" fill="var(--rim-low)"/><rect x="11" y="35" width="178" height="128" rx="10" fill="var(--sweep)"/>${s.marks('var(--sweep-ink)')}`)}
<div style="color:var(--sweep-ink)">${s.text}${label(100, 120, 7, d.times ?? '')}</div>
${svg('<path class="move" d="M98 158L99.2 62L100 56L100.8 62L102 158Z" fill="var(--sweep-needle)"/><path d="M11 136H189V153A10 10 0 0 1 179 163H21A10 10 0 0 1 11 153Z" fill="var(--rim)"/>')}
<div style="color:#17181a">${value(149.2, 12)}</div>`;
    },
    move: (el, k) => turn(el.querySelector('.move'), 100 * (k - 0.5), 158),
  },
  { // Modern: a ring that fills
    draw: (d) => `${svg(`<circle cx="102" cy="104" r="95" fill="var(--panel)"/><circle cx="100" cy="100" r="96" fill="var(--glass)"/><path d="${ARC}" stroke="var(--unlit)" stroke-width="14"/><path class="fill" d="${ARC}" stroke="var(--lit)" stroke-width="14"/><path class="move" d="M100 8V32" stroke="#ff6a4d" stroke-width="5"/>`)}
<div style="color:#fff">${value(100, 24)}${label(58, 174, 8.4, d.min)}${label(d.times ? 132 : 142, 174, 8.4, d.times ? d.max * 100 : d.max)}</div>`,
    move(el, k) {
      el.querySelector('.fill').setAttribute('stroke-dasharray', `${(k * ARC_LENGTH).toFixed(1)} 600`);
      turn(el.querySelector('.move'), 270 * (k - 0.5), 100);
    },
  },
  { // Digital
    draw: (d) => `${svg(`<rect x="6" y="42" width="192" height="122" rx="12" fill="var(--panel)"/><rect x="4" y="38" width="192" height="122" rx="12" fill="#3a3b3e"/><rect x="10" y="44" width="180" height="110" rx="7" fill="var(--glass)"/><path d="${bars(0, BARS)}" fill="var(--unlit)"/><path class="fill" fill="var(--lit)"/>`)}
<div style="color:var(--lit);font-family:var(--mono)">${value(82, 25)}</div><div style="color:#cfcdc4">${label(28, 143, 7.6, d.min)}${label(d.times ? 164 : 170, 143, 7.6, d.times ? d.max * 100 : d.max)}</div>`,
    move: (el, k) => el.querySelector('.fill').setAttribute('d', bars(0, Math.round(k * BARS))),
  },
];

const gauges = [...$('dials').querySelectorAll('.faces')].map((box, i) => {
  box.style.setProperty('--wait', `${i * 0.12}s`);
  box.innerHTML = FACES.map((f) => `<div class="face">${f.draw(DIALS[i])}</div>`).join('');
  return { dial: DIALS[i], faces: [...box.children] };
});

// ---- Running it ----

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const HOLD = 2.5; // seconds on each style
let sec = 12.4, shown = 0, was = 3, held = 0, running = !calm.matches, seen = true, last = 0, written = -1, ticking = false;

const needles = () => {
  const now = engine(sec);
  for (const { dial, faces } of gauges) for (const f of [shown, was]) FACES[f].move(faces[f], part(dial, dial.of(now)));
};
const numbers = () => {
  const n = Math.floor(sec * 5 + 1e-6);
  if (n === written) return;
  written = n;
  const newest = sample(n), [, , rpm, map, lambda] = newest;
  const tape = [4, 3, 2, 1].map((back) => `${json(JSON.stringify(sample(n - back)))}\n`).join('');
  $('tape').innerHTML = `${tape}<b>${json(JSON.stringify(newest))}</b>`;
  $('parts').querySelectorAll('output').forEach((o, i) => { o.textContent = newest[i]; });
  for (const { dial, faces } of gauges) for (const f of faces) f.querySelector('.val').textContent = dial.text(dial.of({ rpm, map, lambda }));
};
const show = (next) => {
  if (next !== shown) [was, shown] = [shown, next];
  held = 0;
  for (const { faces } of gauges) faces.forEach((f, i) => { f.classList.toggle('on', i === shown); f.classList.toggle('was', i === was); });
  needles();
};
const press = () => { $('play').textContent = running ? 'Pause' : 'Play'; };
const frame = (now) => {
  ticking = running && seen;
  if (!ticking) return;
  const step = Math.min(0.1, (now - last) / 1000);
  last = now;
  sec += step;
  if ((held += step) >= HOLD) show((shown + 1) % FACES.length);
  needles();
  signals();
  numbers();
  requestAnimationFrame(frame);
};
const go = () => {
  press();
  if (ticking || !running || !seen) return;
  ticking = true;
  requestAnimationFrame((now) => { last = now; frame(now); });
};
$('play').addEventListener('click', () => { running = !running; go(); });
calm.addEventListener('change', () => { running = !calm.matches; go(); });
// Nothing runs while it's scrolled out of sight.
new IntersectionObserver(([e]) => { seen = e.isIntersecting; go(); }).observe($('dials').closest('.hero'));
show(0);
signals();
numbers();
go();

// ---- What are you making? site.css shows the path in the address. ----

const choices = [...$('choose').children];
const mark = () => {
  const at = choices.find((a) => a.hash === location.hash) ?? choices[0];
  for (const a of choices) if (a === at) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
};
$('choose').addEventListener('click', (e) => {
  const a = e.target.closest('a');
  if (!a) return;
  // The path opens where the last one was, so the page needn't jump to it.
  const top = $('choose').getBoundingClientRect().bottom + parseFloat(getComputedStyle(document.querySelector(a.hash)).marginTop) - parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
  document.querySelector(a.hash).style.scrollMarginTop = `${top}px`;
});
addEventListener('hashchange', mark);
mark();

// ---- Finding a sensor ----

const list = $('list'), rows = [...list.querySelectorAll('li')];
$('more').addEventListener('click', () => list.classList.remove('short'));
$('find').addEventListener('input', (e) => {
  const words = e.target.value.trim().toLowerCase();
  list.classList.toggle('short', !words);
  for (const r of rows) r.hidden = !r.dataset.find.includes(words);
  for (const s of list.querySelectorAll('section')) s.hidden = !s.querySelector('li:not([hidden])');
  $('none').textContent = rows.some((r) => !r.hidden) ? '' : 'No standard name for that yet. Use one under your own domain.';
});
