import { readFileSync } from 'node:fs';
import Ajv from 'ajv/dist/2020.js';
import formats from 'ajv-formats';
import { problems, unchecked } from '../oet.mjs';

const read = (path) => readFileSync(new URL(path, new URL('../', import.meta.url)), 'utf8');
export const load = (path) => JSON.parse(read(path));
export const registry = load('registry.json');

const ajv = new Ajv({ allErrors: true, strictTypes: false, strictRequired: false, strictTuples: false });
formats(ajv);
const validate = ajv.compile(load('schema/line.schema.json'));

/** What's wrong with one line's JSON; empty when it conforms. */
export function checkLine(doc, later) {
  if (!validate(doc)) return validate.errors.filter((e) => e.keyword !== 'if').map((e) => `${e.instancePath || '/'} ${e.message}`);
  return Array.isArray(doc) ? [] : problems(doc, registry, later);
}

/** What's wrong with a log, each with its line number. A cut-off last line is allowed: that is how a log ends when power goes. */
export function checkLog(text) {
  const out = [];
  let streams = null;
  let run, later, sums, id;
  let last = new Map();
  text.split('\n').forEach((raw, i, all) => {
    const { text: l, sum } = unchecked(raw.trim());
    if (!l || l[0] === '#') return;
    let doc;
    try {
      doc = JSON.parse(l);
    } catch {
      if (i < all.length - 1) out.push(`line ${i + 1}: not JSON`);
      return;
    }
    const found = checkLine(doc, doc.oet ? undefined : later);
    if (sum === false) found.push('its checksum is wrong');
    else if (sum === null && sums && !doc.oet) found.push('no checksum, though its description has one');
    if (Array.isArray(doc) && !found.length) {
      const s = streams?.get(doc[0]);
      if (!streams) found.push('a sample before any description');
      else if (!s) found.push(`no stream ${doc[0]}`);
      else if (doc.length - 2 !== s.channels.length) found.push(`stream ${doc[0]} has ${s.channels.length} channels, this sample ${doc.length - 2} values`);
      else if (doc[1] <= last.get(doc[0])) found.push(`stream ${doc[0]}'s time must rise within a run`);
      else last.set(doc[0], doc[1]);
    } else if (doc.oet && !found.length) {
      streams = new Map(doc.streams.map((s) => [s.id, s]));
      if (doc.run !== run) last = new Map();
      run = doc.run;
      later = doc.registry > registry.revision;
      sums = sum === true;
    } else if (doc.log?.id !== undefined && doc.log.id !== id) {
      if (id !== undefined) last = new Map();
      id = doc.log.id;
    }
    out.push(...found.map((f) => `line ${i + 1}: ${f}`));
  });
  if (!streams) out.push('no description');
  return out;
}
