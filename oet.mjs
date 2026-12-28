// Open Engine Telemetry 0.3: a reference implementation with no dependencies, for a browser or Node. SPEC.md has the rules.
// The stream (Bluetooth): decodeFrame, encodeFrames, documentChunks, DocumentReader, command, decodeNote.
// The log (text lines, also over USB): LogReader, readLog, readLogs, line, checked, setupAt, beyond, staleAfter.

export const VERSION = '0.3';
export const BLE = {
  service: 'af0f6710-90d1-4777-b219-2f6ac9ec0921',
  control: '86dbd266-d491-483f-9528-80163081ee17',
  live: 'e7cb02a3-b05c-4bb5-9b0b-ac8c52c2061c',
  playback: '3d1c0f52-6a0e-4b7d-9c55-0f4be2a71d36',
};
/** Features this reader understands, for a description's `requires`. 0.3 defines none. */
const FEATURES = new Set();

/** Whether this reader may read what a description describes: before 1.0 every version may differ. It also reads 0.2, which had no `run`. */
export const canRead = (description) => /^0\.[23](\.\d+)?$/.test(description?.oet ?? '') && (description.requires === undefined || (Array.isArray(description.requires) && description.requires.every((f) => FEATURES.has(f))));

/** Why a description can't be used, or null when it can. */
function unusable(d) {
  if (!canRead(d)) return `This log is Open Engine Telemetry ${String(d.oet).slice(0, 12)}${d.requires ? ` and needs ${String(d.requires).slice(0, 80)}` : ''}; this reader knows ${VERSION}.`;
  const whole = Array.isArray(d.streams) && d.streams.length && d.streams.every((s) => Number.isInteger(s?.id) && Array.isArray(s.channels) && s.channels.length && s.channels.every((c) => typeof c?.id === 'string'));
  const once = (list) => new Set(list).size === list.length;
  return whole && once(d.streams.map((s) => s.id)) && once(d.streams.flatMap((s) => s.channels.map((c) => c.id))) ? null : 'A description in this log is damaged.';
}

/** "mixture.lambda.2" is a second mixture.lambda. */
export const baseId = (id) => id.replace(/\.\d+$/, '');

// ---- The number types of the stream. Each keeps one value for "no reading". ----

const TYPES = {
  u8: { size: 1, get: 'getUint8', set: 'setUint8', none: 0xff, min: 0, max: 0xfe },
  i8: { size: 1, get: 'getInt8', set: 'setInt8', none: -0x80, min: -0x7f, max: 0x7f },
  u16: { size: 2, get: 'getUint16', set: 'setUint16', none: 0xffff, min: 0, max: 0xfffe },
  i16: { size: 2, get: 'getInt16', set: 'setInt16', none: -0x8000, min: -0x7fff, max: 0x7fff },
  u32: { size: 4, get: 'getUint32', set: 'setUint32', none: 0xffffffff, min: 0, max: 0xfffffffe },
  i32: { size: 4, get: 'getInt32', set: 'setInt32', none: -0x80000000, min: -0x7fffffff, max: 0x7fffffff },
  f32: { size: 4, get: 'getFloat32', set: 'setFloat32', none: NaN },
};
const HEADER = 8;

/** The bytes one sample of a stream takes, without the frame's header. */
export const sampleBytes = (stream) => stream.channels.reduce((n, c) => n + TYPES[c.type].size, 0);

// Scaling by 0.1 leaves float noise (0.8350000000000001); no type carries more than ten digits.
const tidy = (v) => Number(v.toPrecision(10));

/** A frame's samples, oldest first: { stream, seq, timeMs, values }. Null when the description doesn't cover it, or uses a number type this reader doesn't know. */
export function decodeFrame(description, bytes) {
  if (bytes.length < HEADER) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const stream = description.streams.find((s) => s.id === v.getUint8(0));
  if (!stream || v.getUint8(1) !== description.layout || stream.channels.some((c) => !TYPES[c.type])) return null;
  const size = sampleBytes(stream);
  const count = (bytes.length - HEADER) / size;
  if (count < 1 || !Number.isInteger(count) || (count > 1 && !stream.everyMs)) return null;
  const [seq, t] = [v.getUint16(2, true), v.getUint32(4, true)];
  const out = [];
  for (let i = 0, at = HEADER; i < count; i++) {
    const values = stream.channels.map((c) => {
      const type = TYPES[c.type];
      const raw = v[type.get](at, true);
      at += type.size;
      return raw === type.none || !Number.isFinite(raw) ? null : tidy(raw * (c.scale ?? 1) + (c.offset ?? 0));
    });
    out.push({ stream: stream.id, seq: (seq + i) & 0xffff, timeMs: tidy(t + i * (stream.everyMs ?? 0)), values });
  }
  return out;
}

/** Samples as frames of at most `payload` bytes (the link's MTU less 3). Several go in one frame when the stream has `everyMs`. */
export function encodeFrames(description, streamId, samples, payload) {
  const stream = description.streams.find((s) => s.id === streamId);
  const size = sampleBytes(stream);
  const room = Math.floor((payload - HEADER) / size);
  if (room < 1) throw new Error(`Stream ${streamId} needs ${HEADER + size} bytes a frame; this link takes ${payload}.`);
  const frames = [];
  for (let i = 0; i < samples.length; ) {
    // A frame holds samples in step: the next must have the next number and fall where everyMs puts it.
    let n = 1;
    while (stream.everyMs && n < room && i + n < samples.length && samples[i + n].seq === ((samples[i].seq + n) & 0xffff) && samples[i + n].timeMs === samples[i].timeMs + n * stream.everyMs) n++;
    const bytes = new Uint8Array(HEADER + n * size);
    const v = new DataView(bytes.buffer);
    v.setUint8(0, stream.id);
    v.setUint8(1, description.layout);
    v.setUint16(2, samples[i].seq, true);
    v.setUint32(4, samples[i].timeMs, true);
    let at = HEADER;
    for (const s of samples.slice(i, i + n)) {
      stream.channels.forEach((c, k) => {
        const type = TYPES[c.type];
        const value = s.values[k];
        let raw = type.none;
        if (value !== null) {
          raw = (value - (c.offset ?? 0)) / (c.scale ?? 1);
          if (c.type !== 'f32') raw = Math.min(type.max, Math.max(type.min, Math.round(raw)));
        }
        v[type.set](at, raw, true);
        at += type.size;
      });
    }
    frames.push(bytes);
    i += n;
  }
  return frames;
}

// ---- Asking a device for things: its description, its stored drives. ----

export const Op = { Describe: 1, List: 2, DescribeLog: 3, Play: 4, Stop: 5 };
export const Result = { Done: 0, BadCommand: 1, NoSuchLog: 2, Busy: 3, Failed: 4 };
const CHUNK_HEADER = 9;

/** A command for the control characteristic. `from` is a byte offset into a document, or for Play a time in the log, ms. */
export function command(op, { log = 0, from = 0 } = {}) {
  const v = new DataView(new ArrayBuffer(9));
  v.setUint8(0, op);
  v.setUint32(1, log, true);
  v.setUint32(5, from, true);
  return new Uint8Array(v.buffer);
}

/** A result note: { op, result }. Null for a document's chunk, which DocumentReader takes. */
export const decodeNote = (bytes) => (bytes.length >= 2 && bytes[0] & 0x80 ? { op: bytes[0] & 0x7f, result: bytes[1] } : null);

/** A JSON document as the notifications that answer `op`, `payload` bytes each. */
export function documentChunks(op, doc, payload, from = 0) {
  const body = new TextEncoder().encode(JSON.stringify(doc));
  const room = payload - CHUNK_HEADER;
  const out = [];
  for (let at = from; at < body.length; at += room) {
    const part = body.subarray(at, at + room);
    const chunk = new Uint8Array(CHUNK_HEADER + part.length);
    const v = new DataView(chunk.buffer);
    v.setUint8(0, op);
    v.setUint32(1, at, true);
    v.setUint32(5, body.length, true);
    chunk.set(part, CHUNK_HEADER);
    out.push(chunk);
  }
  return out;
}

/** Puts one document back together. After a gap, `next` is the offset to ask for. */
export class DocumentReader {
  static MAX = 65536;
  #op;
  #body = null;
  next = 0;
  constructor(op) {
    this.#op = op;
  }
  /** The document once its last chunk is in, else null. Throws when it's too large or isn't JSON. */
  chunk(bytes) {
    if (bytes.length <= CHUNK_HEADER || bytes[0] !== this.#op) return null;
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const [at, total] = [v.getUint32(1, true), v.getUint32(5, true)];
    if (total > DocumentReader.MAX) throw new Error(`A document may be ${DocumentReader.MAX} bytes, not ${total}.`);
    if (this.#body?.length !== total) {
      this.#body = new Uint8Array(total);
      this.next = 0;
    }
    const part = bytes.subarray(CHUNK_HEADER);
    if (at !== this.next || at + part.length > total) return null;
    this.#body.set(part, at);
    this.next += part.length;
    return this.next < total ? null : JSON.parse(new TextDecoder().decode(this.#body));
  }
}

// ---- The log: one line at a time. ----

/** A sample as a log line, without its newline. */
export const line = (s) => JSON.stringify([s.stream, s.timeMs, ...s.values]);

const sum = (text) => new TextEncoder().encode(text).reduce((a, b) => a ^ b, 0);
/** A line with its checksum, for a serial link that can garble one: `*` and two hex digits, every byte before it XORed. */
export const checked = (text) => `${text}*${sum(text).toString(16).toUpperCase().padStart(2, '0')}`;
/** A line without its checksum: { text, sum: true when it had a right one, false a wrong one, null none }. */
export function unchecked(text) {
  const m = text[text.length - 3] === '*' && /^(.*[\]}])\*([0-9A-Fa-f]{2})$/s.exec(text);
  return m ? { text: m[1], sum: sum(m[1]) === parseInt(m[2], 16) } : { text, sum: null };
}

/** A setup with another's sections in place of its own; null takes a section out, and `ext` goes domain by domain. */
function withSections(setup, { run, t, ext, ...sections }) {
  const out = { ...setup, ...sections };
  if (ext) out.ext = { ...setup?.ext, ...ext };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== null));
}
/** What the car was at a time in a part; at its end when no time is given. Null when the log doesn't say. */
export const setupAt = (part, timeMs = Infinity) => part.changes.filter((c) => c.t <= timeMs).reduce(withSections, part.setup);

/** How long a stream's latest sample stays current, ms. Null when the description doesn't say. */
export const staleAfter = ({ staleMs, everyMs }) => staleMs ?? (everyMs ? Math.max(2000, 5 * everyMs) : null);

/** Which of the car's limits a reading is past: 'below', 'above' or null. `rpm` is the engine's, when it is known. */
export function beyond(setup, id, value, rpm = null) {
  const limit = setup?.limits?.[id];
  if (!limit || value === null || value === undefined) return null;
  if (value > limit.above) return 'above';
  return value < limit.below && rpm !== 0 ? 'below' : null;
}

/** A calculated channel's value from the reading it comes from. */
export function calculate({ points, outside }, x) {
  if (x === null || x === undefined) return null;
  const last = points[points.length - 1];
  if (x < points[0][0]) return outside === 'clamp' ? points[0][1] : null;
  if (x > last[0]) return outside === 'clamp' ? last[1] : null;
  const i = Math.max(1, points.findIndex(([px]) => px >= x));
  const [[x0, y0], [x1, y1]] = [points[i - 1], points[i]];
  return tidy(y0 + ((y1 - y0) * (x - x0)) / (x1 - x0));
}

const newLog = () => ({ parts: [], setup: null, info: null, records: [], skipped: 0, unread: [] });

/**
 * Reads a log, or a device's USB text, a line at a time. `log` holds what has been read so far:
 * { parts: [{ description, streams: Map(id → { timeMs, columns }), events, clock, setup, changes }], setup, info, records, skipped, unread }.
 * A part is one run of the device under one description: its times are on one clock. Its `setup` is what the car was, and
 * `changes` what was changed during it; setupAt puts them together. The log's own `setup` is the latest. `records` are the
 * lines this reader doesn't know, as they came. `unread` says why any stretch couldn't be read. `logs` has every log, for a
 * file that holds several.
 */
export class LogReader {
  logs = [newLog()];
  #described = '';
  /** Each stream's latest two times. */
  #last = new Map();
  /** The latest part began after the latest `log` line. */
  #fresh = false;
  /** The latest description couldn't be used, so what follows it can't be read either. */
  #blind = false;
  /** The latest description had a checksum, so every line after it must. */
  #sums = false;

  get log() {
    return this.logs[this.logs.length - 1];
  }

  line(raw) {
    const { text, sum } = unchecked(raw.trim());
    if (!text || text[0] === '#') return;
    let doc;
    try {
      doc = JSON.parse(text);
    } catch {
      this.#garbled(text);
      return;
    }
    const describes = typeof doc === 'object' && doc !== null && 'oet' in doc;
    if (sum === false || (sum === null && this.#sums && !describes)) this.#skip();
    else if (Array.isArray(doc)) this.#sample(doc);
    else if (typeof doc !== 'object' || doc === null) this.#skip();
    else if (describes) this.#describe(doc, text, sum === true);
    else this.#record(doc);
  }

  #skip() {
    this.log.skipped++;
  }

  #part() {
    return this.log.parts[this.log.parts.length - 1];
  }

  /** A line that isn't JSON. One cut off by a power cut can have the next run's description straight after it. */
  #garbled(text) {
    this.#skip();
    const at = text.lastIndexOf('{"oet"');
    if (at > 0) {
      try {
        const doc = JSON.parse(text.slice(at));
        this.#describe(doc, text.slice(at), false);
        return;
      } catch {
        // Not whole either.
      }
    }
    // A description was lost here, so the numbers after it may not be what the last one says.
    if (text.includes('"oet"')) this.#stop('A description in this log is damaged.');
  }

  #stop(why) {
    this.#blind = true;
    this.#described = '';
    if (this.log.unread.at(-1) !== why) this.log.unread.push(why);
  }

  #describe(doc, text, sums) {
    const why = unusable(doc);
    if (why) return this.#stop(why);
    this.#sums = sums;
    // A device repeats its description for whoever just connected; the same one again changes nothing.
    if (text !== this.#described) this.#start(doc);
    this.#described = text;
    this.#blind = false;
  }

  #start(description) {
    const before = this.#part();
    // The same run described again, with a sensor added say, is still on the same clock.
    const same = before && description.run !== undefined && description.run === before.description.run;
    if (!same) this.#last.clear();
    this.#fresh = true;
    const streams = new Map(description.streams.map((s) => [s.id, { timeMs: [], columns: Object.fromEntries(s.channels.map((c) => [c.id, []])) }]));
    this.log.parts.push({ description, streams, events: [], clock: same ? before.clock : null, setup: before ? setupAt(before) : this.log.setup, changes: [] });
  }

  #sample([id, t, ...values]) {
    const known = this.#blind ? undefined : this.#part()?.description.streams.find((s) => s.id === id);
    // A line with a value missing can't say which one, so none of it is used.
    if (!known || !Number.isFinite(t) || values.length !== known.channels.length || values.some((v) => v !== null && typeof v !== 'number')) return this.#skip();
    const [last, before] = this.#last.get(id) ?? [-Infinity, -Infinity];
    let previous = last;
    if (this.#part().description.run === undefined) {
      // 0.2 had no run: time falling within a stream is a device that restarted.
      if (t < last) this.#start(this.#part().description);
    } else if (t <= last) {
      // Within a run time only rises. Either this sample came twice or its time is wrong, or the last one's was.
      this.#skip();
      const to = this.#part().streams.get(id);
      if (t <= before || !to.timeMs.length) return;
      to.timeMs.pop();
      for (const column of Object.values(to.columns)) column.pop();
      previous = before;
    }
    this.#last.set(id, [t, previous]);
    const to = this.#part().streams.get(id);
    to.timeMs.push(t);
    known.channels.forEach((c, i) => to.columns[c.id].push(values[i]));
  }

  #record(doc) {
    const part = this.#blind ? undefined : this.#part();
    if (doc.log) this.#info(doc.log);
    else if (doc.setup) this.#setup(doc);
    else if (doc.event || doc.clock) {
      if (!part) this.#skip();
      else if (doc.event) part.events.push(doc.event);
      else for (const p of this.log.parts) if (p === part || (part.description.run !== undefined && p.description.run === part.description.run)) p.clock = doc.clock;
    }
    // Any other record is someone's own, or from a later version: not an error, and kept for whoever knows it.
    else this.log.records.push(doc);
  }

  #setup(doc) {
    const { run, t } = doc.setup;
    const { log } = this;
    if (run === undefined && this.#blind) return this.#skip();
    const parts = run === undefined ? log.parts.slice(-1) : log.parts.filter((p) => p.description.run === run);
    if (run !== undefined && !parts.length) return void log.records.push(doc);
    for (const p of parts) {
      if (t === undefined) p.setup = withSections(p.setup, doc.setup);
      else p.changes.push(doc.setup);
    }
    log.setup = log.parts.length ? setupAt(log.parts.at(-1)) : withSections(log.setup, doc.setup);
  }

  /** Another id is another log, described by the description just read, or by the one before it when none was. */
  #info(info) {
    if (info.id !== undefined && this.log.info?.id !== undefined && info.id !== this.log.info.id) {
      const last = this.#blind ? undefined : this.#part();
      const unused = last && this.#fresh && [...last.streams.values()].every((s) => !s.timeMs.length) && !last.events.length;
      if (unused) this.log.parts.pop();
      this.logs.push(newLog());
      this.#last.clear();
      if (last) this.#start(last.description);
    }
    this.log.info = { ...this.log.info, ...info };
    this.#fresh = false;
  }
}

/** Every log in a file. A last line cut off mid-write is skipped, and counted. Throws only when none of the file can be read. */
export function readLogs(text) {
  const reader = new LogReader();
  for (const l of text.replace(/^\uFEFF/, '').split('\n')) reader.line(l);
  const why = reader.logs.flatMap((l) => l.unread)[0];
  if (why && !reader.logs.some((l) => l.parts.length)) throw new Error(why);
  return reader.logs;
}

/** A file's log: the first, when it holds several. */
export const readLog = (text) => readLogs(text)[0];

/** A part's channels as { timeMs, values }, calculated ones included. */
export function channel(part, id) {
  for (const s of part.streams.values()) if (id in s.columns) return { timeMs: s.timeMs, values: s.columns[id] };
  const c = part.description.calculated?.find((x) => x.id === id);
  const from = c && channel(part, c.from);
  return from ? { timeMs: from.timeMs, values: from.values.map((v) => calculate(c, v)) } : null;
}

/** When a sample happened, or null when nothing told this part's clock the time. */
export const realTime = (part, timeMs) => (part.clock ? new Date(Date.parse(part.clock.utc) + timeMs - part.clock.t) : null);

const own = (name) => name.includes('/');
const POSITION = /^(bank \d+|cylinder \d+|[a-z]+)( (bank \d+|cylinder \d+|[a-z]+))*$/;

/**
 * What's wrong with a line that passes its schema; empty when nothing is. Every name must be the registry's or under a
 * domain. `later`: the log says its names come from a newer registry than this one, so a name it lacks is no mistake.
 */
export function problems(doc, registry, later = doc.registry > registry.revision) {
  const out = [];
  const named = (name, list, what) => {
    if (!later && !own(name) && !Object.hasOwn(list, name)) out.push(`${name} isn't a standard ${what}: use one from registry.json, or put your own under your domain, as example.com/${name.split('.').pop().toLowerCase().replace(/[^a-z0-9]+/g, '_')}`);
  };
  const placed = (position) => {
    if (position === undefined || later || own(position)) return;
    if (!POSITION.test(position) || position.replace(/(bank|cylinder) \d+/g, '').split(' ').some((w) => w && !Object.hasOwn(registry.positions, w))) out.push(`"${position}" isn't a standard position: use words from registry.json, such as "rear" or "bank 1"`);
  };
  if (doc.oet) described(doc, registry, out, named, placed);
  if (doc.event) named(doc.event.type, registry.events, 'event');
  for (const [id, { below, above }] of Object.entries(doc.setup?.limits ?? {})) {
    named(baseId(id), Object.fromEntries(registry.channels.map((c) => [c.id, c])), 'channel');
    if (below >= above) out.push(`${id}: its limits leave no reading that is fine`);
  }
  for (const carburetor of doc.setup?.carburetors ?? []) {
    placed(carburetor.position);
    for (const p of carburetor.parts ?? []) {
      named(p.part, registry.parts, 'part');
      placed(p.position);
      if (p.unit !== undefined) named(p.unit, registry.units, 'unit');
    }
  }
  if (!doc.oet && !later) for (const key of Object.keys(doc)) if (!own(key) && !['log', 'setup', 'event', 'clock'].includes(key)) out.push(`a "${key}" line isn't standard: put your own under your domain, as example.com/${key}`);
  return out;
}

function described(description, registry, out, named, placed) {
  const units = Object.fromEntries(registry.channels.map((c) => [c.id, c.unit]));
  const sent = new Set();
  const seen = (c) => {
    const id = baseId(c.id);
    const unit = Object.hasOwn(units, id) ? units[id] : undefined;
    if (!unit) named(id, units, 'channel');
    if (unit && unit !== c.unit) out.push(`${c.id} must be in ${unit}, not ${c.unit}`);
    else if (!unit) named(c.unit, registry.units, 'unit');
    placed(c.position);
    if (c.min >= c.max) out.push(`${c.id}: its min must be less than its max`);
  };
  const ids = new Set();
  for (const s of description.streams) {
    if (ids.has(s.id)) out.push(`stream ${s.id} is listed twice`);
    ids.add(s.id);
    for (const c of s.channels) {
      if (sent.has(c.id)) out.push(`${c.id} is listed twice`);
      sent.add(c.id);
      seen(c);
    }
  }
  const calculated = new Set();
  for (const c of description.calculated ?? []) {
    if (sent.has(c.id) || calculated.has(c.id)) out.push(`${c.id} is listed twice`);
    calculated.add(c.id);
    if (!sent.has(c.from)) out.push(`${c.id} comes from ${c.from}, which no stream sends`);
    if (c.points.some(([x], i, p) => i && x <= p[i - 1][0])) out.push(`${c.id}: its points' inputs must rise`);
    seen(c);
  }
}
