import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, test } from 'node:test';
import { checkLine, checkLog, registry } from '../tools/schema.mjs';
import { decodeFrame } from '../oet.mjs';
import { json } from '../site/json.js';
import { build } from '../tools/site.mjs';

const out = mkdtempSync(join(tmpdir(), 'oet-site-'));
after(() => rmSync(out, { recursive: true }));
build(out);
const guides = readdirSync(new URL('../guides', import.meta.url)).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3));
const page = (path) => readFileSync(join(out, path), 'utf8');
const text = (html) => html.replace(/<[^>]+>/g, '');

test('the readings page has every standard channel, each with an example and an address of its own', () => {
  const rows = [...page('readings/index.html').matchAll(/<tr class="reading" role="row" id="([^"]+)".*?data-label="Example"><div><code class="json">(.*?)<\/code>/g)].map((m) => [m[0], m[1], text(m[2])]);
  assert.deepEqual(rows.map((m) => m[1]).sort(), registry.channels.map((c) => c.id).sort());
  for (const [, id, value] of rows) assert.ok(Number.isFinite(Number(value)), id);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(new URL('../site/readings.json', import.meta.url), 'utf8'))).sort(), registry.channels.map((c) => c.id).sort());
  assert.doesNotMatch(page('readings/index.html'), /SPEC\.md/);
});

test('the checker in the browser finds what the one on the command line does', async () => {
  const at = (path) => import(pathToFileURL(join(out, path)));
  const [{ checker }, { default: validate }] = [await at('tools/checker.mjs'), await at('tools/validate.js')];
  const browser = checker(validate, JSON.parse(page('registry.json')));
  for (const name of ['drive.oet', 'extensions.oet', 'made-up-drive.oet']) {
    const log = page(`examples/${name}`);
    assert.deepEqual(browser.checkLog(log), [], name);
    for (const broken of [log.replace('"unit":"rpm"', '"unit":"rps"'), log.replace(/\n\[1,/, '\n["1",'), log.slice(0, -4), log.slice(log.indexOf('\n') + 1), '', 'time,rpm\n0,820\n']) assert.deepEqual(browser.checkLog(broken), checkLog(broken), name);
  }
});

test('a mistake in a description is reported once, not for each sample after it', () => {
  const found = checkLog(page('examples/made-up-drive.oet').replace('"unit":"rpm"', '"unit":"rps"'));
  assert.ok(found.length >= 1 && found.length <= 3, found.join('\n'));
});

test("the home page's description and log lines conform", () => {
  const home = page('index.html');
  const description = JSON.parse([...home.match(/id="description">([\s\S]*?)<\/ol>/)[1].matchAll(/<code[^>]*>(.*)<\/code>/g)].map((m) => text(m[1])).join('').replaceAll('&quot;', '"'));
  assert.deepEqual(checkLine(description), []);
  const lines = text(home.match(/<pre id="tape"[^>]*>([\s\S]*?)<\/pre>/)[1]);
  assert.deepEqual(checkLog(`${JSON.stringify(description)}\n${lines}\n`), []);
  const apart = [...home.matchAll(/<output>(.*?)<\/output>/g)].map((m) => Number(m[1]));
  assert.deepEqual(apart, JSON.parse(lines.split('\n').at(-1)));
});

test('JSON is colored by what each piece is, and its text never changes', () => {
  const kinds = (s) => [...json(s).matchAll(/class="j-(\w+)">(.*?)<\/span>/g)].map((m) => `${m[1]} ${text(m[2])}`);
  assert.deepEqual(kinds('{"a": "b:", "n":-1.5e3,"x":null}').filter((k) => !k.startsWith('mark')), ['key &quot;a&quot;', 'str &quot;b:&quot;', 'key &quot;n&quot;', 'num -1.5e3', 'key &quot;x&quot;', 'word null']);
  assert.deepEqual(kinds('[1]*3F'), ['mark [', 'num 1', 'mark ]']);
  assert.equal(json('"<b>"'), '<span class="j-str">&quot;&lt;b&gt;&quot;</span>');
  const plain = (html) => text(html).replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
  const blocks = [...readFileSync(new URL('../SPEC.md', import.meta.url), 'utf8').matchAll(/^```\w*\n([\s\S]*?)\n```/gm)].map((m) => m[1]);
  assert.deepEqual([...page('spec/index.html').matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/g)].map((m) => plain(m[1])), blocks);
  for (const [, line] of page('spec/index.html').matchAll(/<span class="line"[^>]*>(.*)/g)) assert.match(line, /class="j-/);
});

test('the picture of a frame is a real one', () => {
  const picture = page('site/frame.svg'), all = (kind) => [...picture.matchAll(kind)].map((m) => m[1]);
  const bytes = Uint8Array.from(all(/class="byte"[^>]*>(\w+)</g), (b) => parseInt(b, 16));
  const description = JSON.parse(page('examples/description.json'));
  const [sample] = decodeFrame(description, bytes);
  assert.deepEqual([sample.stream, sample.timeMs, ...sample.values], [1, 61000, 820, 2.5]);
  assert.deepEqual(all(/class="name"[^>]*>([\w.]+)</g).slice(4), description.streams[0].channels.map((c) => c.id));
  const alt = [...page('spec/index.html').matchAll(/<svg role="img" aria-label="([^"]+)"/g)].map((m) => m[1]).find((s) => s.startsWith('Bytes'));
  for (const said of all(/<text[^>]*>([^<]+)<\/text>/g).filter((t) => /[=.]|ms|rpm/.test(t))) assert.ok(alt.includes(said), said);
});

test('everything llms.txt points to on the site is there', () => {
  const links = [...page('llms.txt').matchAll(/\]\(https:\/\/openenginetelemetry\.org\/([^)]+)\)/g)].map((m) => m[1]);
  assert.ok(links.length >= 8);
  for (const path of links) assert.ok(existsSync(join(out, path)), path);
  assert.doesNotMatch(page('llms.txt'), /\{\{/);
});

test("the home page's JavaScript is colored, and its text never changes", () => {
  const source = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8').match(/<code class="js">([\s\S]*?)<\/code>/)[1];
  const built = page('index.html').match(/<code class="js">([\s\S]*?)<\/code>/)[1];
  assert.equal(text(built), source);
  for (const kind of ['word', 'key', 'str', 'num', 'note']) assert.ok(built.includes(`class="j-${kind}"`), kind);
});

test('every block of code has a copy button and colors', () => {
  for (const path of ['index.html', 'spec/index.html', 'check/index.html']) {
    const blocks = page(path).split('<div class="block').slice(1).map((s) => s.slice(0, s.search(/<\/(pre|ol)>/)));
    assert.ok(blocks.length, path);
    for (const block of blocks) assert.match(block, /class="copy [^]*class="j-/, path);
  }
});

test('search engines get a sitemap, and a title, description and address for each page in it', () => {
  const urls = [...page('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]), seen = new Set();
  assert.equal(urls.length, 7 + guides.length);
  for (const url of urls) {
    const html = page(`${url.replace('https://openenginetelemetry.org/', '')}index.html`), title = html.match(/<title>(.*?)<\/title>/)[1], about = html.match(/name="description" content="(.*?)"/)[1];
    assert.equal(html.match(/rel="canonical" href="(.*?)"/)[1], url);
    assert.ok(about.length > 60 && about.length < 175, `${url}: ${about.length}`);
    for (const said of [title, about]) { assert.ok(!seen.has(said), said); seen.add(said); }
    assert.equal(html.match(/<h1/g).length, 1, url);
    for (const [, data] of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)) assert.equal(JSON.parse(data)['@context'], 'https://schema.org');
  }
  assert.match(page('robots.txt'), /Sitemap: https:\/\/openenginetelemetry\.org\/sitemap\.xml/);
});

test('the video is there, with a picture, captions and its real length on the button', () => {
  const [, href, picture, length] = page('index.html').match(/class="film" href="([^"]+)"><img src="([^"]+)"[^]*?<span>(\d:\d\d)<\/span>/);
  assert.ok(existsSync(join(out, href)) && existsSync(join(out, picture)));
  const film = readFileSync(join(out, href)), at = film.indexOf('mvhd') + 16, seconds = film.readUInt32BE(at + 4) / film.readUInt32BE(at);
  assert.equal(`${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`, length);
  const times = [...page('explainer.vtt').matchAll(/^00:(\d\d):(\d\d\.\d{3}) --> 00:(\d\d):(\d\d\.\d{3})$/gm)].map(([, a, b, c, d]) => [a * 60 + +b, c * 60 + +d]);
  assert.ok(times.length > 20 && times.every(([from, to]) => from < to && to <= seconds));
});

test('a guide shows its code whole, on the page and as Markdown', () => {
  const plain = (html) => text(html).replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
  let files = 0;
  for (const name of guides) {
    const md = page(`guides/${name}.md`), blocks = [...page(`guides/${name}/index.html`).matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/g)].map((m) => plain(m[1]));
    for (const [, file] of readFileSync(new URL(`../guides/${name}.md`, import.meta.url), 'utf8').matchAll(/^\[.*\]\((.*\.(?:ino|py))\)$/gm)) {
      const code = page(`guides/${file}`).trimEnd();
      assert.ok(blocks.includes(code) && md.includes(code), file);
      files++;
    }
    assert.doesNotMatch(md.replace(/^```[^]*?^```/gm, ''), /\]\((?!https:|#)/, name);
  }
  assert.equal(files, 5);
});

test('a page with words to change links to the file they are in', () => {
  const file = (path) => page(path).match(/\/edit\/main\/([^"]+)"/)?.[1];
  assert.equal(file('spec/index.html'), 'SPEC.md');
  assert.equal(file('readings/index.html'), 'registry.json');
  for (const path of ['check', 'works-with', 'status']) assert.equal(file(`${path}/index.html`), `site/${path}.html`);
  for (const name of guides) assert.equal(file(`guides/${name}/index.html`), `guides/${name}.md`);
  for (const path of ['index.html', 'guides/index.html', '404.html']) assert.equal(file(path), undefined, path);
});
test('each choice on the home page opens a path, and every path has a choice', () => {
  const home = page('index.html'), choices = [...home.match(/id="choose"[^>]*>([\s\S]*?)<\/nav>/)[1].matchAll(/href="#(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(choices, [...home.matchAll(/<section class="path" id="(\w+)"/g)].map((m) => m[1]));
  // site.css names each one, to work without a script.
  for (const id of choices) assert.ok(page('site.css').includes(`#${id}:target`), id);
});

test('every link within the site goes somewhere', () => {
  for (const from of ['index.html', ...['spec', 'readings', 'check', 'works-with', 'status', 'guides', ...guides.map((g) => `guides/${g}`)].map((p) => `${p}/index.html`)]) {
    assert.doesNotMatch(page(from), /\{\{/);
    for (const [, href] of page(from).matchAll(/(?:href|src)="([^"]*)"/g)) {
      // Vercel serves the visit counter itself, so it isn't in the build.
      if (/^(https|mailto):|^\/_vercel\//.test(href)) continue;
      const [path, id] = href.split('#');
      let to = path ? posix.join(posix.dirname(from), path) : from;
      if (!path.length || to.endsWith('/') || to === '.') to = path ? posix.join(to, 'index.html') : from;
      assert.ok(existsSync(join(out, to)), `${from}: ${href}`);
      if (id) assert.ok(page(to).includes(`id="${id}"`), `${from}: ${href}`);
    }
  }
});

test('every page counts visits once, and says so', () => {
  const pages = readdirSync(out, { recursive: true }).map(String).filter((f) => f.endsWith('.html'));
  assert.ok(pages.length > 10);
  for (const f of pages) {
    assert.equal(page(f).split('/_vercel/insights/script.js').length, 2, f);
    assert.match(page(f), /counts visits with/, f);
  }
});
