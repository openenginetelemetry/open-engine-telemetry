// Opens a log in the page: what's wrong with it, and a chart of each reading. Nothing leaves the browser.
import { channel, readLogs, setupAt, staleAfter } from './oet.mjs';
import { escape, json } from './json.js';

const $ = (id) => document.getElementById(id);
const result = $('result');
const LARGEST = 100e6, WIDE = 600, TALL = 80, SHOWN = 50;

/** The format's rules and names, fetched once, when they're first needed. */
let rules;
const load = () => rules ??= Promise.all([import('./tools/checker.mjs'), import('./tools/validate.js'), fetch(new URL('registry.json', import.meta.url)).then((r) => r.json())])
  .then(([{ checker }, { default: validate }, registry]) => ({ ...checker(validate, registry), names: new Map(registry.channels.map((c) => [c.id, c.name])) }))
  .catch((e) => { rules = undefined; throw e; });

/** Units with a shorter way to show them. */
const SIGNS = { degC: '°C', deg: '°', 'deg/s': '°/s', lambda: 'λ' };
const clock = (ms) => { const s = Math.max(0, ms) / 1000, m = Math.floor(s / 60); return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`; };
const number = (v) => (v === null || v === undefined ? 'No reading' : String(+v.toPrecision(5)));
const count = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

async function textOf(file) {
  if (file.size > LARGEST) throw new Error('That file is over 100 MB, which is more than this page can open.');
  if (!/\.gz$/i.test(file.name)) return file.text();
  let size = 0;
  const limit = new TransformStream({ transform(part, to) { if ((size += part.length) > LARGEST) throw new Error('too large'); to.enqueue(part); } });
  try {
    return await new Response(file.stream().pipeThrough(new DecompressionStream('gzip')).pipeThrough(limit)).text();
  } catch {
    throw new Error(size > LARGEST ? 'That file is over 100 MB once unpacked, which is more than this page can open.' : 'That file is damaged, or isn’t compressed with gzip.');
  }
}

/** What was found, as HTML. */
function verdict(name, found) {
  const list = found.slice(0, SHOWN).map((p) => `<li>${escape(p)}</li>`).join('');
  return `<div class="verdict ${found.length ? 'bad' : 'good'}"><h2>${found.length ? count(found.length, 'problem') : 'No problems found'}</h2><p>${escape(name)}</p>${list ? `<ol>${list}</ol>` : ''}${found.length > SHOWN ? `<p>These are the first ${SHOWN}.</p>` : ''}</div>`;
}

/** A line through the readings, broken where there are none. A long log has several to a pixel, so each keeps its lowest and highest. */
function draw({ timeMs, values }, from, to, low, high, gap) {
  const x = (t) => ((t - from) / (to - from || 1)) * WIDE, y = (v) => TALL - 4 - ((v - low) / (high - low || 1)) * (TALL - 8);
  let d = '', pen = false, last = null, at = null;
  const put = (t, v) => { d += `${pen ? 'L' : 'M'}${x(t).toFixed(1)} ${y(v).toFixed(1)}`; pen = true; };
  const flush = () => {
    if (!at) return;
    const ends = at.least[0] <= at.most[0] ? [at.least, at.most] : [at.most, at.least];
    put(...ends[0]);
    if (ends[1][0] !== ends[0][0]) put(...ends[1]);
    else if (!last) d += 'h0.1';
    at = null;
  };
  timeMs.forEach((t, i) => {
    const v = values[i];
    if (v === null || (gap && last !== null && t - last > gap)) { flush(); pen = false; }
    last = t;
    if (v === null) return;
    const pixel = Math.floor(x(t));
    if (at && at.pixel !== pixel) flush();
    if (!at) at = { pixel, least: [t, v], most: [t, v] };
    if (v < at.least[1]) at.least = [t, v];
    if (v > at.most[1]) at.most = [t, v];
  });
  flush();
  return d;
}

/** The reading at a time: the latest one before it, if it was still current. */
function readingAt({ timeMs, values }, t, gap) {
  let [a, b] = [0, timeMs.length];
  while (a < b) { const m = (a + b) >> 1; if (timeMs[m] <= t) a = m + 1; else b = m; }
  return a && !(gap && t - timeMs[a - 1] > gap) ? values[a - 1] : null;
}

/** One run's charts, with a slider that reads them all at one time. */
function charts(part, names, into) {
  const all = part.description.streams.flatMap((s) => s.channels.map((c) => ({ c, gap: staleAfter(s) })));
  for (const c of part.description.calculated ?? []) all.push({ c, gap: all.find((o) => o.c.id === c.from)?.gap, made: true });
  const shown = all.filter(({ c }) => !/^position\.l/.test(c.id)).map((o) => ({ ...o, data: channel(part, o.c.id) })).filter((o) => o.data);
  const times = [...part.streams.values()].filter((s) => s.timeMs.length);
  if (!times.length) { into.innerHTML = '<p>This run has no samples.</p>'; return; }
  const from = Math.min(...times.map((s) => s.timeMs[0])), to = Math.max(...times.map((s) => s.timeMs.at(-1)));
  into.innerHTML = `<div class="scrub"><label for="time">Time</label><input id="time" type="range" min="${from}" max="${to}" step="any" value="${from}"><output id="now"></output></div>
<div class="charts">${shown.map(({ c, data, gap, made }) => {
    let [low, high] = [Infinity, -Infinity];
    for (const v of data.values) if (v !== null) { if (v < low) low = v; if (v > high) high = v; }
    const some = low <= high, name = c.name ?? names.get(c.id.replace(/\.\d+$/, '')) ?? c.id;
    const path = some ? draw(data, from, to, low === high ? low - 1 : low, low === high ? high + 1 : high, gap) : '';
    return `<figure class="chart"><figcaption><strong>${escape(name)}</strong> <span>${[SIGNS[c.unit] ?? c.unit, c.position, made && 'calculated'].filter(Boolean).map(escape).join(', ')}</span><output></output></figcaption>
<div class="plot"><svg viewBox="0 0 ${WIDE} ${TALL}" preserveAspectRatio="none" role="img" aria-label="${escape(some ? `${name}, from ${number(low)} to ${number(high)} ${c.unit}` : `${name}: no readings`)}"><path d="${path}"/></svg><i></i></div><p>${some ? `${number(low)} to ${number(high)}` : 'No readings'}</p></figure>`;
  }).join('')}</div>`;
  const slider = into.querySelector('#time'), figures = [...into.querySelectorAll('.chart')];
  const read = () => {
    const t = Number(slider.value);
    into.querySelector('#now').textContent = clock(t - from);
    slider.setAttribute('aria-valuetext', clock(t - from));
    figures.forEach((f, i) => {
      f.querySelector('output').textContent = number(readingAt(shown[i].data, t, shown[i].gap));
      f.querySelector('i').style.left = `${((t - from) / (to - from || 1)) * 100}%`;
    });
  };
  slider.addEventListener('input', read);
  const point = (e) => {
    const plot = e.target.closest('.plot');
    if (!plot) return;
    const box = plot.getBoundingClientRect();
    slider.value = from + Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * (to - from);
    read();
  };
  for (const kind of ['pointerdown', 'pointermove']) into.querySelector('.charts').addEventListener(kind, point);
  read();
}

const facts = (list) => `<dl class="facts">${list.filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${escape(v)}</dd></div>`).join('')}</dl>`;

function showLog(name, text, found, names) {
  let logs;
  try {
    logs = readLogs(text);
  } catch (e) {
    result.innerHTML = verdict(name, found.length ? found : [e.message]);
    return;
  }
  const runs = logs.flatMap((log, i) => log.parts.map((part) => ({ log, part, i })));
  result.innerHTML = `${verdict(name, found)}${runs.length > 1 ? `<div class="run"><label for="run">Run</label><select id="run">${runs.map(({ log, part }, i) => `<option value="${i}">${escape(`${i + 1}. ${log.info?.title ?? 'Untitled'}, run ${part.description.run ?? '?'}`)}</option>`).join('')}</select></div>` : ''}<div id="part"></div>`;
  const open = (i) => {
    if (!runs[i]) return;
    const { log, part } = runs[i], { device } = part.description, setup = setupAt(part), into = $('part');
    const samples = [...part.streams.values()].reduce((n, s) => n + s.timeMs.length, 0);
    const ends = [...part.streams.values()].filter((s) => s.timeMs.length).flatMap((s) => [s.timeMs[0], s.timeMs.at(-1)]);
    const located = part.description.streams.some((s) => s.channels.some((c) => /^position\.l/.test(c.id)));
    into.innerHTML = `${part.description.simulated ? '<p class="warn">These readings are simulated.</p>' : ''}${located ? '<p class="warn">This log says where the car was. Take that out before you share it.</p>' : ''}
${facts([['Title', log.info?.title], ['Device', device && [device.make, device.model, device.firmware].filter(Boolean).join(' ')], ['Length', ends.length ? clock(Math.max(...ends) - Math.min(...ends)) : ''], ['Samples', samples.toLocaleString()], ['Started', part.clock && ends.length ? new Date(Date.parse(part.clock.utc) + Math.min(...ends) - part.clock.t).toLocaleString() : '']])}
<div id="charts"></div>
${part.events.length ? `<h2>Events</h2><ul class="events">${part.events.slice(0, 200).map((e) => `<li><b>${ends.length ? clock(e.t - Math.min(...ends)) : ''}</b> ${escape(e.type)}${e.durationMs ? `, ${number(e.durationMs / 1000)} s` : ''}${e.text ? `: ${escape(e.text)}` : ''}</li>`).join('')}</ul>` : ''}
${setup && Object.keys(setup).length ? `<details><summary>The car’s setup</summary><div class="block"><div>JSON${$('copy').innerHTML}</div><pre tabindex="0"><code>${json(JSON.stringify(setup, null, 2))}</code></pre></div></details>` : ''}`;
    charts(part, names, $('charts'));
  };
  $('run')?.addEventListener('change', (e) => open(Number(e.target.value)));
  open(0);
}

let latest = 0;
async function show(name, get) {
  const mine = ++latest;
  result.innerHTML = '<p>Checking…</p>';
  try {
    $('said').textContent = 'Checking';
    const [{ checkLine, checkLog, names }, text] = await Promise.all([load(), get()]);
    if (mine !== latest) return;
    if (/\.json$/i.test(name)) {
      const doc = JSON.parse(text), found = doc?.oet ? checkLine(doc) : ['This isn’t a device’s description: it has no "oet".'];
      result.innerHTML = `${verdict(name, found)}${found.length ? '' : `<ul class="events">${doc.streams.flatMap((s) => s.channels).map((c) => `<li><b>${escape(c.id)}</b> ${escape(c.unit)}</li>`).join('')}</ul>`}`;
    } else showLog(name, text, checkLog(text), names);
    // Only the outcome is read out: the charts' numbers change with every move of the slider.
    $('said').textContent = `${name}: ${result.querySelector('h2').textContent}`;
  } catch (e) {
    if (mine === latest) $('said').textContent = `That didn’t open. ${e.message}`;
    if (mine === latest) result.innerHTML = `<div class="verdict bad"><h2>That didn’t open</h2><p>${escape(e.message)}</p></div>`;
  }
}

const open = (file) => file && show(file.name, () => textOf(file));
$('file').addEventListener('change', (e) => { open(e.target.files[0]); e.target.value = ''; });
$('sample').addEventListener('click', () => show('made-up-drive.oet', () => fetch(new URL('examples/made-up-drive.oet', import.meta.url)).then((r) => { if (!r.ok) throw new Error('The sample couldn’t be fetched. Check your connection and try again.'); return r.text(); })));
// Anywhere on the page will do, so a near miss doesn't make the browser leave it.
const over = (on) => $('drop').classList.toggle('over', on);
addEventListener('dragover', (e) => { e.preventDefault(); over(true); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) over(false); });
addEventListener('drop', (e) => { e.preventDefault(); over(false); open(e.dataTransfer.files[0]); });
