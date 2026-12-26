// node tools/site.mjs [FOLDER]   Builds openenginetelemetry.org into _site/: the home page from site/ and registry.json, the specification from SPEC.md.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';
import { VERSION } from '../oet.mjs';
import { escape, json } from '../site/json.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (path) => readFileSync(join(root, path), 'utf8');
/** A drawing from site/icons, in the page itself so it takes the color of the text beside it. */
const icon = (name) => read(`site/icons/${name}.svg`).replace(/<!--.*?-->|<title>.*?<\/title>/gs, '').trim()
  .replace(/<svg[^>]*>/, (tag) => `<svg class="icon icon-${name}" viewBox="0 0 24 24" ${/stroke=/.test(tag) ? 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"' : 'fill="currentColor"'} aria-hidden="true">`)
  .replace(/\s*\n\s*/g, '');

const GROUPS = { engine: 'Engine', intake: 'Intake and air', ambient: 'Intake and air', mixture: 'Mixture and exhaust', exhaust: 'Mixture and exhaust', fuel: 'Fuel', carburetor: 'Carburetor', electrical: 'Car', vehicle: 'Car', position: 'Position', input: 'Raw inputs' };
const UNITS = { degC: '°C', lambda: 'λ', bool: 'on/off', deg: '°', 'deg/s': '°/s', count: 'number' };
/** Words people search for that aren't in the name. */
const ALSO = { 'intake.map': 'vacuum', 'mixture.lambda': 'afr air-fuel wideband' };

function sensors(channels) {
  const groups = Map.groupBy(channels, (c) => { const kind = c.id.split('.')[0]; return GROUPS[kind] ?? kind; });
  return [...groups].map(([name, rows]) => `<section><h3>${escape(name)}</h3><ul>
${rows.map((c) => `<li data-find="${escape(`${c.id} ${c.name} ${c.unit} ${ALSO[c.id] ?? ''}`.toLowerCase())}"><span>${escape(c.name)}</span><b>${escape(UNITS[c.unit] ?? c.unit)}</b><code>${escape(c.id)}</code></li>`).join('\n')}
</ul></section>`).join('\n');
}

const isJson = (text) => /^["{[][^]/.test(text);
/** Each line in its own block, so one too long for the page wraps under itself. */
const lines = (text) => text.split('\n').map((line, i, all) => `<span class="line" style="--i:${line.search(/\S|$/)}">${(isJson(text) ? json : escape)(line)}${i < all.length - 1 ? '\n' : ''}</span>`).join('');
/** Colors what's marked class="json" in a page. It can have tags in it. */
const colored = (html) => html.replace(/(<(code|pre)\b[^>]*\bclass="json"[^>]*>)([\s\S]*?)(?=<\/\2>)/g, (_, open, tag, inner) => open + inner.split(/(<[^>]+>)/).map((s, i) => (i % 2 ? s : json(s))).join(''));

const JS = /(\/\/.*)|('[^'\n]*')|\b(import|from|const)\b|([a-z]\w*)(?=\()|\b(\d+)\b/gi;
/** Colors what's marked class="js" in a page, in the same colors as JSON. */
const script = (html) => html.replace(/(<code class="js">)([\s\S]*?)(?=<\/code>)/g, (_, open, inner) => open + inner.replace(JS, (token, note, string, word, call) => `<span class="j-${note ? 'note' : string ? 'str' : word ? 'word' : call ? 'key' : 'num'}">${token}</span>`));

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
        const to = /^(#|https?:)/.test(href) ? href : `${repo}/blob/main/${href}`;
        return `<a href="${escape(to)}">${this.parser.parseInline(tokens)}</a>`;
      },
      code: ({ text, lang }) => `<div class="block"><div>${lang === 'json' ? 'JSON' : 'Log'}</div><pre tabindex="0"><code>${lines(text)}</code></pre></div>\n`,
      // Drawings go in the page itself, to use its fonts.
      image: ({ href, text }) => read(href).trim().replace('<svg ', `<svg role="img" aria-label="${escape(text)}" `),
      codespan: ({ text }) => `<code>${(isJson(text) ? json : escape)(text)}</code>`,
    },
  });
  // The page has its own title.
  const spec = marked.parse(read('SPEC.md').replace(/^# .*\n/, '')).replace(/<table>/g, '<div class="scroll"><table>').replace(/<\/table>/g, '</table></div>');
  return { spec, contents: contents.join('\n') };
}

export function build(out) {
  const { channels } = JSON.parse(read('registry.json'));
  const repo = JSON.parse(read('package.json')).repository.url.replace(/^git\+|\.git$/g, '');
  const parts = {
    repo, version: VERSION, count: channels.length, sensors: sensors(channels), ...specification(repo),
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
  const fill = (html) => html.replace(/\{\{icon ([\w-]+)\}\}/g, (_, name) => icon(name)).replace(/\{\{(\w+)\}\}/g, (_, name) => {
    if (!(name in parts)) throw new Error(`site: nothing to put in {{${name}}}`);
    return parts[name];
  });
  parts.footer = fill(read('site/footer.html'));
  mkdirSync(join(out, 'spec'), { recursive: true });
  mkdirSync(join(out, 'schema'), { recursive: true });
  writeFileSync(join(out, 'index.html'), script(colored(fill(read('site/index.html')))));
  writeFileSync(join(out, 'spec/index.html'), fill(read('site/spec.html')));
  writeFileSync(join(out, 'llms.txt'), fill(read('site/llms.txt')));
  for (const f of ['site.css', 'site.js', 'json.js', 'copy.js', 'theme.js', 'icon.svg', 'favicon.ico', 'apple-touch-icon.png']) cpSync(join(root, 'site', f), join(out, f));
  cpSync(join(root, 'site/icons/LICENSE'), join(out, 'icons-license.txt'));
  cpSync(join(root, 'brand/social-preview.png'), join(out, 'social-preview.png'));
  // The files themselves, at addresses a tool can fetch. SPEC.md's own links to them work too.
  for (const f of ['oet.mjs', 'oet.d.mts', 'examples', 'site/frame.svg']) cpSync(join(root, f), join(out, f), { recursive: true });
  for (const [from, to] of [['SPEC.md', 'spec.md'], ['registry.json', 'registry.json'], ['schema/line.schema.json', 'schema/line.schema.json']]) cpSync(join(root, from), join(out, to));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = resolve(process.argv[2] ?? join(root, '_site'));
  if (!process.argv[2]) rmSync(out, { recursive: true, force: true });
  build(out);
  console.log(`built ${out}`);
}
