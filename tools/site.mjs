// node tools/site.mjs [FOLDER]   Builds openenginetelemetry.org into _site/: the home page from site/ and registry.json, the specification from SPEC.md.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';
import { VERSION } from '../oet.mjs';
import { escape, json } from '../site/json.js';
import { browserValidator } from './schema.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (path) => readFileSync(join(root, path), 'utf8');
/** A drawing from site/icons, in the page itself so it takes the color of the text beside it. */
const icon = (name) => read(`site/icons/${name}.svg`).replace(/<!--.*?-->|<title>.*?<\/title>/gs, '').trim()
  .replace(/<svg[^>]*>/, (tag) => `<svg class="icon icon-${name}" viewBox="0 0 24 24" ${/stroke=/.test(tag) ? 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"' : 'fill="currentColor"'} aria-hidden="true">`)
  .replace(/\s*\n\s*/g, '');

const GROUPS = { engine: 'Engine', intake: 'Intake and air', ambient: 'Intake and air', mixture: 'Mixture and exhaust', exhaust: 'Mixture and exhaust', fuel: 'Fuel', carburetor: 'Carburetor', electrical: 'Car', vehicle: 'Car', position: 'Location', input: 'Raw inputs' };
const UNITS = { degC: '°C', lambda: 'λ', bool: 'on/off', deg: '°', 'deg/s': '°/s', count: 'number' };
/** Words people search for that aren't in the name. */
const ALSO = { 'intake.map': 'vacuum', 'mixture.lambda': 'afr air-fuel wideband' };

const findable = (c) => escape(`${c.id} ${c.name} ${c.unit} ${(c.obd2 ?? []).join(' ')} ${ALSO[c.id] ?? ''}`.toLowerCase());

/** Every standard channel, each with an address of its own: /readings/#engine.rpm. */
function readings(channels) {
  const place = (name) => name.toLowerCase().replace(/[^a-z]+/g, '-');
  const examples = JSON.parse(read('site/readings.json'));
  const about = (text) => escape(text).replace('see Location in SPEC.md', '<a href="../spec/#location">see Location</a>').replace('see SPEC.md', '<a href="../spec/#vacuum-lambda-and-throttle">see why</a>');
  const groups = Map.groupBy(channels, (c) => { const kind = c.id.split('.')[0]; return GROUPS[kind] ?? kind; });
  const jump = [...groups.keys()].map((name) => `<a href="#${place(name)}">${escape(name)}</a>`).join('');
  const list = [...groups].map(([name, rows]) => `<section id="${place(name)}"><h2>${escape(name)}</h2><div class="readings">
${rows.map((c) => {
    const [value, means] = examples[c.id];
    return `<article class="reading" id="${escape(c.id)}" data-find="${findable(c)}"><h3><a href="#${escape(c.id)}">${escape(c.name)}</a> <b>${escape(UNITS[c.unit] ?? c.unit)}</b></h3><code class="id">${escape(c.id)}</code><p>${about(c.about)}</p><dl><div><dt>Example</dt><dd><code class="json">${value}</code>, ${escape(means)}</dd></div>${c.obd2 ? `<div><dt>OBD-II</dt><dd>PID ${c.obd2.map(escape).join(' or ')}</dd></div>` : ''}${c.vss ? `<div><dt>VSS</dt><dd><code>${escape(c.vss).replaceAll('.', '.<wbr>')}</code></dd></div>` : ''}</dl></article>`;
  }).join('\n')}
</div></section>`).join('\n');
  return { jump, readings: list };
}
/** The ones most loggers have, for the home page. */
const COMMON = ['engine.rpm', 'mixture.lambda', 'intake.map', 'engine.coolant_temp', 'engine.oil_pressure', 'fuel.pressure', 'electrical.battery', 'vehicle.speed', 'engine.timing_advance'];
const common = (channels) => COMMON.map((id) => channels.find((c) => c.id === id)).map((c) => `<li><a href="readings/#${c.id}">${escape(c.name)}</a><b>${escape(UNITS[c.unit] ?? c.unit)}</b><code>${c.id}</code></li>`).join('\n');
const names = (list) => Object.entries(list).map(([name, means]) => `<div><dt><code>${escape(name)}</code></dt><dd>${escape(means)}</dd></div>`).join('');

/** The specification's drawings. */
const DRAWINGS = ['connect', 'connecting', 'lost-sample', 'resuming', 'frame'].map((name) => `site/${name}.svg`);

const isJson = (text) => /^(["{[][^]|-?\d+(\.\d+)?$|(true|false|null)$)/.test(text);
/** A button of two icons: site.css shows the check once it has copied. */
const copy = `<button class="copy live" type="button" aria-label="Copy" title="Copy">${icon('copy')}${icon('check')}</button>`;
/** Each line in its own block, so one too long for the page wraps under itself. */
const lines = (text) => text.split('\n').map((line, i, all) => `<span class="line" style="--i:${line.search(/\S|$/)}">${(isJson(text) ? json : escape)(line)}${i < all.length - 1 ? '\n' : ''}</span>`).join('');
/** Colors what's marked class="json" in a page. It can have tags in it. */
const colored = (html) => html.replace(/(<(code|pre)\b[^>]*\bclass="json"[^>]*>)([\s\S]*?)(?=<\/\2>)/g, (_, open, tag, inner) => open + inner.split(/(<[^>]+>)/).map((s, i) => (i % 2 ? s : json(s))).join(''));

const JS = /(\/\/.*)|('[^'\n]*')|\b(import|from|const)\b|([a-z]\w*)(?=\()|\b(\d+)\b/gi;
/** Colors what's marked class="js" in a page, in the same colors as JSON. */
const script = (html) => html.replace(/(<code class="js">)([\s\S]*?)(?=<\/code>)/g, (_, open, inner) => open + inner.replace(JS, (token, note, string, word, call) => `<span class="j-${note ? 'note' : string ? 'str' : word ? 'word' : call ? 'key' : 'num'}">${token}</span>`));

const SH = /(#.*)|(?<=^\s*)(\w+)|(\S*[./]\S*)/gm;
/** Colors what's marked class="sh" in a page: the program, and the files it's given. */
const shell = (html) => html.replace(/(<code class="sh">)([\s\S]*?)(?=<\/code>)/g, (_, open, inner) => open + inner.replace(SH, (token, note, program) => `<span class="j-${note ? 'note' : program ? 'word' : 'str'}">${token}</span>`));
const paint = (html) => shell(script(colored(html)));

/** SPEC.md as HTML. Headings get the ids GitHub gives them, so a link to a section works in both places. */
function specification(repo) {
  const contents = [], used = new Map();
  const slug = (text) => {
    const s = text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-'), n = used.get(s) ?? 0;
    used.set(s, n + 1);
    return n ? `${s}-${n}` : s;
  };
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth, text }) {
        const id = slug(text), html = this.parser.parseInline(tokens);
        if (depth <= 3) contents.push(`<a${depth === 3 ? ' class="sub"' : ''} href="#${id}">${html.replace(/<\/?code>/g, '')}</a>`);
        return `<h${depth} id="${id}"><a href="#${id}">${html}</a></h${depth}>\n`;
      },
      link({ href, tokens }) {
        // The site has its own copy of some files.
        const to = /^(#|https?:)/.test(href) ? href : /^(examples\/|oet\.mjs$|registry\.json$)/.test(href) ? `../${href}` : `${repo}/blob/main/${href}`;
        return `<a href="${escape(to)}">${this.parser.parseInline(tokens)}</a>`;
      },
      code: ({ text, lang }) => `<div class="block"><div>${lang === 'json' ? 'JSON' : 'Log'}${copy}</div><pre tabindex="0"><code>${lines(text)}</code></pre></div>\n`,
      // Drawings go in the page itself, to use its fonts.
      image: ({ href, text }) => read(href).trim().replace('<svg ', `<svg role="img" aria-label="${escape(text)}" `),
      codespan: ({ text }) => `<code>${(isJson(text) ? json : escape)(text)}</code>`,
    },
  });
  // The page has its own title.
  const spec = marked.parse(read('SPEC.md').replace(/^# .*\n/, '')).replace(/<table>/g, '<div class="scroll"><table>').replace(/<\/table>/g, '</table></div>');
  return { spec, contents: contents.join('\n') };
}

/** The pages made from site/page.html. Each has its own words in site/NAME.html. */
const PAGES = {
  readings: { title: 'Readings', about: 'Every standard reading in Open Engine Telemetry: its name, unit, meaning, an example and its OBD-II code.' },
  check: { title: 'Check a log', about: 'Open an engine log in your browser to see its readings and whether it follows the Open Engine Telemetry format.' },
  'works-with': { title: 'Works with', about: 'Devices and apps that use Open Engine Telemetry, and how to add yours.' },
  status: { title: 'Status', about: 'What in Open Engine Telemetry is written, tested and tried on a real device.' },
};
/** The top of a page. `at` is that page's address, and `up` leads from it to the home page. */
const top = (at, up, { repo, logo, theme }) => {
  const to = (path, name) => `<a href="${up}${path}/"${path === at ? ' aria-current="page"' : ''}>${name}</a>`;
  return `<a class="skip" href="#content">Skip to the content</a><header class="top"><a class="brand" href="${up || './'}">${logo}</a><nav aria-label="Main">${to('spec', 'Specification')}${to('readings', 'Readings')}${to('check', 'Check a log')}${to('works-with', 'Works with')}</nav><a class="github" href="${repo}">${icon('github')}<span>GitHub</span></a>${theme}</header>`;
};

export function build(out) {
  const registry = JSON.parse(read('registry.json')), { channels } = registry;
  const repo = JSON.parse(read('package.json')).repository.url.replace(/^git\+|\.git$/g, '');
  const parts = {
    copy, repo, version: VERSION, count: channels.length, ...readings(channels), common: common(channels),
    units: names(registry.units), parts: names(registry.parts), positions: names(registry.positions), events: names(registry.events), ...specification(repo),
    // Takes the color of the text around it, so one drawing works by day and by night.
    logo: read('site/logo.svg').trim(),
    // A moon by day and a sun by night: site.css colors in only one.
    theme: '<button class="theme" type="button" aria-label="Switch between light and dark" title="Switch between light and dark">' + icon('moon') + icon('sun') + '</button>',
    preview: `<meta property="og:site_name" content="Open Engine Telemetry">
<meta property="og:type" content="website">
<meta property="og:image" content="https://openenginetelemetry.org/social-preview.png">
<meta property="og:image:width" content="1280">
<meta property="og:image:height" content="640">
<meta property="og:image:alt" content="Open Engine Telemetry: an open format for logging and streaming engine data">
<meta name="twitter:card" content="summary_large_image">`,
    fonts: `<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;600&amp;family=JetBrains+Mono:wght@400;600&amp;family=Saira+Semi+Condensed:wght@600;700&amp;display=swap">`,
  };
  const fill = (html, own = {}) => html.replace(/\{\{icon ([\w-]+)\}\}/g, (_, name) => icon(name)).replace(/\{\{(\w+)\}\}/g, (_, name) => {
    const from = name in own ? own : parts;
    if (!(name in from)) throw new Error(`site: nothing to put in {{${name}}}`);
    return from[name];
  });
  const around = (path, up) => ({ top: top(path, up, parts), footer: fill(read('site/footer.html'), { up }) });
  mkdirSync(join(out, 'spec'), { recursive: true });
  mkdirSync(join(out, 'schema'), { recursive: true });
  writeFileSync(join(out, 'index.html'), paint(fill(read('site/index.html'), around('', ''))));
  writeFileSync(join(out, 'spec/index.html'), fill(read('site/spec.html'), around('spec', '../')));
  for (const [path, page] of Object.entries(PAGES)) {
    mkdirSync(join(out, path), { recursive: true });
    writeFileSync(join(out, path, 'index.html'), fill(read('site/page.html'), { ...page, path, ...around(path, '../'), body: paint(fill(read(`site/${path}.html`))) }));
  }
  writeFileSync(join(out, 'llms.txt'), fill(read('site/llms.txt')));
  for (const f of ['site.css', 'site.js', 'json.js', 'copy.js', 'theme.js', 'readings.js', 'check.js', 'contents.js', 'icon.svg', 'favicon.ico', 'apple-touch-icon.png']) cpSync(join(root, 'site', f), join(out, f));
  cpSync(join(root, 'site/icons/LICENSE'), join(out, 'icons-license.txt'));
  cpSync(join(root, 'brand/social-preview.png'), join(out, 'social-preview.png'));
  mkdirSync(join(out, 'tools'), { recursive: true });
  writeFileSync(join(out, 'tools/validate.js'), browserValidator());
  // The files themselves, at addresses a tool can fetch. SPEC.md's own links to them work too.
  for (const f of ['oet.mjs', 'oet.d.mts', 'examples', 'tools/checker.mjs', ...DRAWINGS]) cpSync(join(root, f), join(out, f), { recursive: true });
  for (const [from, to] of [['SPEC.md', 'spec.md'], ['registry.json', 'registry.json'], ['schema/line.schema.json', 'schema/line.schema.json']]) cpSync(join(root, from), join(out, to));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = resolve(process.argv[2] ?? join(root, '_site'));
  if (!process.argv[2]) rmSync(out, { recursive: true, force: true });
  build(out);
  console.log(`built ${out}`);
}
