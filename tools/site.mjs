// node tools/site.mjs [FOLDER]   Builds openenginetelemetry.org into _site/: the home page from site/ and registry.json, the specification from SPEC.md.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';
import { VERSION } from '../oet.mjs';
import { escape, json } from '../site/json.js';
import { green } from './color.mjs';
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
  const cell = (label, html, name = '') => `<td role="cell" data-label="${label}"${name && ` class="${name}"`}>${html}</td>`;
  /** What a reading has no code or name for is blank to look at, and "None" to a screen reader. */
  const maybe = (label, html) => cell(label, html || '<span class="unseen">None</span>', html ? '' : 'none');
  const head = ['Reading', 'Unit', 'What it is', 'Example', 'OBD-II', 'VSS'].map((h) => `<th role="columnheader" scope="col">${h}</th>`).join('');
  const list = [...groups].map(([name, rows]) => `<section id="${place(name)}"><h2>${escape(name)}</h2><table class="readings" role="table" aria-label="${escape(name)}"><thead role="rowgroup"><tr role="row">${head}</tr></thead><tbody role="rowgroup">
${rows.map((c) => {
    const [value, means] = examples[c.id];
    return `<tr class="reading" role="row" id="${escape(c.id)}" data-find="${findable(c)}"><th role="rowheader" scope="row"><h3><a href="#${escape(c.id)}">${escape(c.name)}</a></h3><code class="id">${escape(c.id)}</code></th>${cell('Unit', `<b>${escape(UNITS[c.unit] ?? c.unit)}</b>`)}${cell('What it is', about(c.about), 'about')}${cell('Example', `<div><code class="json">${value}</code><span>${escape(means)}</span></div>`)}${maybe('OBD-II', c.obd2 && `PID ${c.obd2.map(escape).join(' or ')}`)}${maybe('VSS', c.vss && `<code>${escape(c.vss).replaceAll('.', '.<wbr>')}</code>`)}</tr>`;
  }).join('\n')}
</tbody></table></section>`).join('\n');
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
/** Colors words for an agent, or a table of numbers: its headings, addresses and numbers. */
const wordy = (text) => text.replace(/^(#+ .*)|(https:\/\/[^\s,]*[^\s,.])|(?<![\w./-])(\d+(?:\.\d+)?)(?![\w./-])/gm, (token, head, url) => `<span class="j-${head ? 'word' : url ? 'str' : 'num'}">${token}</span>`);
const paint = (html) => shell(script(colored(html))).replace(/(<code class="text">)([\s\S]*?)(?=<\/code>)/g, (_, open, inner) => open + wordy(inner));

const WORDS = {
  cpp: /^(#include|const|volatile|static|unsigned|int|long|float|bool|char|void|if|else|return|true|false|sizeof|File|Preferences|Print|IRAM_ATTR)$/,
  python: /^(import|from|def|return|yield|for|in|if|else|elif|not|and|or|is|with|as|try|except|continue|lambda|None|True|False)$/,
};
const CODE = /(\/\/.*|(?<![\w"'])#(?!include).*)|("{3}[^]*?"{3}|<[\w.]+\.h>|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|(#include\b|[A-Za-z_]\w*)(\s*\()?|(\b\d[\w.]*)/g;
/** Colors a sketch or a Python script, in the same colors as JSON. */
const program = (text, lang) => {
  let html = '', done = 0;
  const add = (kind, token) => { html += kind ? token.split('\n').map((t) => `<span class="j-${kind}">${escape(t)}</span>`).join('\n') : escape(token); };
  for (const m of text.matchAll(CODE)) {
    const [token, note, string, name, call = ''] = m;
    add(null, text.slice(done, m.index));
    if (name) { add(WORDS[lang].test(name) ? 'word' : call ? 'key' : null, name); add(null, call); } else add(note ? 'note' : string ? 'str' : 'num', token);
    done = m.index + token.length;
  }
  return html + escape(text.slice(done));
};
/** A guide's code, by the kind of file it is. */
const KINDS = { ino: 'cpp', py: 'python' }, LABELS = { cpp: 'Arduino sketch', python: 'Python', sh: 'Terminal', text: 'Text' };
const block = (text, lang, file) => `<div class="block"><div>${file ? `<a href="../${file}" download>${escape(file.split('/').pop())}</a>` : LABELS[lang]}${copy}</div><pre tabindex="0">${lang === 'sh' ? shell(`<code class="sh">${escape(text)}</code>`) : `<code>${WORDS[lang] ? program(text, lang) : wordy(escape(text))}</code>`}</pre></div>\n`;

/** guides/NAME.md. A link to a sketch or script, alone in a paragraph, brings in the file itself. */
const GUIDES = {
  'esp32-engine-data-logger': { title: 'ESP32 engine data logger: RPM and wideband over USB', short: 'Build an ESP32 engine data logger', about: 'An ESP32 sketch that logs engine RPM and a wideband sensor over USB in an open format, with wiring and how to check it.' },
  'esp32-sd-card-engine-logger': { title: 'Log RPM and wideband to an SD card with an ESP32', short: 'Log RPM and a wideband to an SD card', about: 'An ESP32 sketch that logs engine speed and air-fuel ratio to an SD card and survives the power going off, with wiring.' },
  'esp32-bluetooth-engine-data': { title: 'Send engine data over Bluetooth from an ESP32', short: 'Send readings over Bluetooth', about: 'An ESP32 sketch that streams engine RPM and manifold pressure to a phone over Bluetooth Low Energy in an open format, and how to check it.' },
  'read-engine-log-python': { title: 'Read an engine data log in Python', short: 'Read an engine log in Python', about: 'A short Python script, with nothing to install, that reads an .oet engine log and turns RPM, lambda or any other reading into CSV.' },
  'convert-csv-engine-log': { title: 'Convert a CSV engine log to an open format', short: 'Convert a CSV log to .oet', about: 'A Python script that turns a CSV engine log from any data logger into an open .oet log, with common unit conversions.' },
  'coding-agents': { title: 'Engine data logging with AI coding agents', short: 'Use the format with a coding agent', about: 'One line to have an AI coding agent use the Open Engine Telemetry format in your firmware or app, and text for AGENTS.md.' },
};
const EMBED = /^\[[^\]]+\]\(((?:\.\.\/)?[\w/-]+\.(ino|py))\)$/;
/** The guide as Markdown for an agent: its code in place, and links that work from the site. */
const plain = (md) => md.split('\n').map((l) => {
  const [, file, kind] = l.match(EMBED) ?? [];
  return file ? `\`\`\`${KINDS[kind]}\n${read(`guides/${file}`).trimEnd()}\n\`\`\`` : l.replaceAll('](../SPEC.md', '](https://openenginetelemetry.org/spec.md').replace(/\]\(\.\.\/(registry\.json|examples\/)/g, '](https://openenginetelemetry.org/$1').replace(/\]\((?=[\w-]+\.md)/g, '](https://openenginetelemetry.org/guides/');
}).join('\n').replaceAll('](../', `](${repository()}/blob/main/`);
function guide(name) {
  const slug = slugs();
  const marked = new Marked({ renderer: {
    heading({ tokens, depth, text }) { const id = slug(text); return `<h${depth} id="${id}"><a href="#${id}">${this.parser.parseInline(tokens)}</a></h${depth}>\n`; },
    link({ href, tokens }) {
      const to = href.startsWith('https://openenginetelemetry.org/') ? href.replace('https://openenginetelemetry.org/', '../../')
        : /^(#|https?:)/.test(href) ? href
        : href.startsWith('../SPEC.md') ? href.replace('../SPEC.md', '../../spec/')
        : href === '../registry.json' ? '../../readings/'
        : href.startsWith('../examples/') ? `../${href}`
        : href.startsWith('../') ? `${repository()}/blob/main/${href.slice(3)}`
        : `../${href.replace(/\.md(?=#|$)/, '/')}`;
      return `<a href="${escape(to)}">${this.parser.parseInline(tokens)}</a>`;
    },
    paragraph({ tokens, raw }) { const [, file, kind] = raw.trim().match(EMBED) ?? []; return file ? block(read(`guides/${file}`).trimEnd(), KINDS[kind], file) : `<p>${this.parser.parseInline(tokens)}</p>\n`; },
    code: ({ text, lang }) => block(text, lang),
    codespan: ({ text }) => `<code>${(isJson(text) ? json : escape)(text)}</code>`,
  } });
  return marked.parse(read(`guides/${name}.md`).replace(/^# .*\n/, '')).replace(/<table>/g, '<div class="scroll"><table>').replace(/<\/table>/g, '</table></div>');
}

/** SPEC.md as HTML. Headings get the ids GitHub gives them, so a link to a section works in both places. */
const repository = () => JSON.parse(read('package.json')).repository.url.replace(/^git\+|\.git$/g, '');
/** Ids for headings, the way GitHub makes them. */
function slugs() {
  const used = new Map();
  return (text) => {
    const s = text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-'), n = used.get(s) ?? 0;
    used.set(s, n + 1);
    return n ? `${s}-${n}` : s;
  };
}
function specification(repo) {
  const contents = [], slug = slugs();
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
  readings: { title: 'Readings', head: 'Standard names and units for engine sensor readings', about: 'Names, units and OBD-II codes for engine readings, such as RPM, lambda, manifold pressure and oil pressure, with an example of each.' },
  check: { title: 'Check a log', head: 'Check and chart an engine data log', about: 'Open an engine log in your browser to see its readings and whether it follows the Open Engine Telemetry format.' },
  'works-with': { title: 'Works with', head: 'Loggers and apps that use the format', about: 'Devices and apps that use Open Engine Telemetry, and how to add yours.' },
  status: { title: 'Status', head: 'What has been tested so far', about: 'What in Open Engine Telemetry is written, tested and tried on a real device.' },
};
/** What a search engine reads about a page. */
const ld = (data) => `\n<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...data }).replaceAll('<', '\\u003c')}</script>`;

/** The top of a page. `at` is that page's address, and `up` leads from it to the home page. */
const top = (at, up, { repo, logo, theme }) => {
  const to = (path, name) => `<a href="${up}${path}/"${path === at ? ' aria-current="page"' : ''}>${name}</a>`;
  return `<a class="skip" href="#content">Skip to the content</a><header class="top"><a class="brand" href="${up || './'}">${logo}</a><nav aria-label="Main">${to('spec', 'Specification')}${to('readings', 'Readings')}${to('check', 'Check a log')}${to('works-with', 'Works with')}</nav><a class="github" href="${repo}">${icon('github')}<span>GitHub</span></a>${theme}</header>`;
};

export function build(out) {
  const registry = JSON.parse(read('registry.json')), { channels } = registry;
  const repo = repository();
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
  // `file` is where the page's words are, for a link to change them.
  const edit = (file) => `<p class="in edit"><a href="${repo}/edit/main/${file}">${icon('github')}Edit this page on GitHub</a></p>\n`;
  const around = (path, up, file) => ({ top: top(path, up, parts), edit: file ? edit(file) : '', footer: fill(read('site/footer.html'), { up }) });
  mkdirSync(join(out, 'spec'), { recursive: true });
  mkdirSync(join(out, 'schema'), { recursive: true });
  const guides = Object.entries(GUIDES);
  const list = (up) => `<ul class="guides">${guides.map(([name, g]) => `<li><a href="${up}${name}/">${escape(g.short)}</a><p>${escape(g.about)}</p></li>`).join('')}</ul>`;
  writeFileSync(join(out, 'index.html'), paint(fill(read('site/index.html'), { ...around('', ''), guides: list('guides/'), data: ld({ '@type': 'WebSite', name: 'Open Engine Telemetry', url: 'https://openenginetelemetry.org/' }) })));
  writeFileSync(join(out, 'spec/index.html'), fill(read('site/spec.html'), around('spec', '../', 'SPEC.md')));
  for (const [path, page] of Object.entries(PAGES)) {
    mkdirSync(join(out, path), { recursive: true });
    writeFileSync(join(out, path, 'index.html'), fill(read('site/page.html'), { ...page, data: '', path, ...around(path, '../', path === 'readings' ? 'registry.json' : `site/${path}.html`), body: paint(fill(read(`site/${path}.html`))) }));
  }
  mkdirSync(join(out, 'guides'), { recursive: true });
  const index = { title: 'Guides', head: 'How to log engine data: ESP32, SD card, Python', about: 'Short how-to guides with code for logging engine data with an ESP32, reading a log in Python and converting CSV.' };
  writeFileSync(join(out, 'guides/index.html'), fill(read('site/page.html'), { ...index, data: '', path: 'guides', ...around('guides', '../'), body: `<div id="content" class="in main narrow"><p class="intro">Code to start from. Each guide says how to check that it works.</p>${list('')}</div>` }));
  for (const [name, g] of guides) {
    const path = `guides/${name}`, url = `https://openenginetelemetry.org/${path}/`;
    const data = ld({ '@type': 'TechArticle', headline: g.title, description: g.about, url, image: 'https://openenginetelemetry.org/social-preview.png', inLanguage: 'en', publisher: { '@type': 'Organization', name: 'Open Engine Telemetry', url: 'https://openenginetelemetry.org/' } })
      + ld({ '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Guides', item: 'https://openenginetelemetry.org/guides/' }, { '@type': 'ListItem', position: 2, name: g.short }] })
      + `\n<link rel="alternate" type="text/markdown" href="../${name}.md">`;
    mkdirSync(join(out, path), { recursive: true });
    const body = `<div id="content" class="in main"><article class="guide">${guide(name)}<p class="after"><a href="../">All guides</a>. Something doesn’t work? <a href="${repo}/issues/new?template=problem.yml">Tell us</a>.</p></article></div>\n<script type="module" src="../../copy.js"></script>`;
    // Its files are one folder further down than the other pages'.
    writeFileSync(join(out, path, 'index.html'), fill(read('site/page.html').replaceAll('="../', '="../../'), { title: g.short, head: g.title, about: g.about, data, path, ...around('guides', '../../', `guides/${name}.md`), body }));
    writeFileSync(join(out, `${path}.md`), plain(read(`guides/${name}.md`)));
  }
  for (const f of ['esp32-usb', 'esp32-sd', 'python']) cpSync(join(root, 'guides', f), join(out, 'guides', f), { recursive: true, filter: (from) => !from.includes('__pycache__') });
  cpSync(join(root, 'arduino/examples'), join(out, 'arduino/examples'), { recursive: true });
  writeFileSync(join(out, '404.html'), fill(read('site/page.html').replace('<link rel="canonical"', '<meta name="robots" content="noindex">\n<link rel="canonical"').replaceAll('="../', '="/'), { title: 'Page not found', head: 'Page not found', about: 'There is no page at this address.', data: '', path: '404', ...around('404', '/'), body: '<div id="content" class="in main narrow"><p class="intro">There’s no page at this address. Try the <a href="/">home page</a>, the <a href="/spec/">specification</a> or the <a href="/guides/">guides</a>.</p></div>' }).replace(/\n<link rel="canonical"[^>]*>/, ''));
  // What a search engine should find.
  const pages = ['', 'spec', ...Object.keys(PAGES), 'guides', ...guides.map(([name]) => `guides/${name}`)];
  writeFileSync(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map((p) => `<url><loc>https://openenginetelemetry.org/${p && `${p}/`}</loc></url>`).join('\n')}\n</urlset>\n`);
  writeFileSync(join(out, 'robots.txt'), 'User-agent: *\nAllow: /\n\nSitemap: https://openenginetelemetry.org/sitemap.xml\n');
  writeFileSync(join(out, 'llms.txt'), fill(read('site/llms.txt')));
  for (const f of ['site.css', 'site.js', 'json.js', 'copy.js', 'theme.js', 'readings.js', 'check.js', 'contents.js', 'icon.svg', 'favicon.ico', 'explainer.mp4', 'explainer.jpg', 'explainer.vtt', 'video.js', 'apple-touch-icon.png']) cpSync(join(root, 'site', f), join(out, f));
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
  console.log(`${green('✓')} built ${out}`);
}
