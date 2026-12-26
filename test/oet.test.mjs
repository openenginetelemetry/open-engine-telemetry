import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { beyond, calculate, canRead, channel, checked, command, decodeFrame, decodeNote, documentChunks, DocumentReader, encodeFrames, line, Op, readLog, readLogs, realTime, sampleBytes, setupAt, staleAfter } from '../oet.mjs';
import { checkLine, checkLog, load } from '../tools/schema.mjs';

const example = (name) => readFileSync(new URL(`../examples/${name}`, import.meta.url), 'utf8');
const description = () => load('examples/description.json');
const sample = (seq, timeMs, ...values) => ({ stream: 1, seq, timeMs, values });

// ---- the stream

test('a frame is these exact bytes, and reads back', () => {
  const [frame] = encodeFrames(description(), 1, [sample(7, 1000, 820, 2.5)], 20);
  assert.deepEqual([...frame], [1, 1, 7, 0, 0xe8, 3, 0, 0, 0x34, 3, 0xc4, 9]);
  assert.deepEqual(decodeFrame(description(), frame), [sample(7, 1000, 820, 2.5)]);
});

test('no reading is null, never zero, in every type', () => {
  for (const type of ['u8', 'i8', 'u16', 'i16', 'u32', 'i32', 'f32']) {
    const d = { oet: '0.3', run: 1, layout: 0, streams: [{ id: 1, channels: [{ id: 'input.voltage', unit: 'V', type }, { id: 'input.voltage.2', unit: 'V', type }] }] };
    const [frame] = encodeFrames(d, 1, [sample(0, 0, null, 0)], 20);
    assert.deepEqual(decodeFrame(d, frame)[0].values, [null, 0], type);
  }
});

test('a reading too large for its type is sent as the largest, not as none and not wrapped', () => {
  const [frame] = encodeFrames(description(), 1, [sample(0, 0, 99999, -1)], 20);
  assert.deepEqual(decodeFrame(description(), frame)[0].values, [65534, 0]);
});

test('steady samples share a frame; a missed one starts another', () => {
  const samples = [0, 1, 2, 4, 5].map((i) => sample(65534 + i & 0xffff, i * 50, 800 + i, 1));
  const frames = encodeFrames(description(), 1, samples, 182);
  assert.equal(frames.length, 2);
  assert.deepEqual(frames.flatMap((f) => decodeFrame(description(), f)), samples);
  assert.equal(encodeFrames(description(), 1, samples, 12).length, 5, 'one to a frame where only one fits');
});

test('a frame from another layout, an unknown stream or one cut short is not guessed at', () => {
  const d = description();
  const [frame] = encodeFrames(d, 1, [sample(7, 1000, 820, 2.5)], 20);
  assert.equal(decodeFrame({ ...d, layout: 2 }, frame), null);
  assert.equal(decodeFrame(d, frame.with(0, 9)), null);
  for (let n = 0; n < frame.length; n++) assert.equal(decodeFrame(d, frame.subarray(0, n)), null);
});

test('a description survives the smallest packets, and a gap is asked for again', () => {
  const chunks = documentChunks(Op.Describe, description(), 20);
  const reader = new DocumentReader(Op.Describe);
  reader.chunk(chunks[0]);
  assert.equal(reader.chunk(chunks[2]), null, 'a chunk after a gap is not used');
  assert.deepEqual([...command(Op.Describe, { from: reader.next })], [1, 0, 0, 0, 0, 11, 0, 0, 0]);
  const again = documentChunks(Op.Describe, description(), 20, reader.next);
  assert.deepEqual(again.map((c) => reader.chunk(c)).at(-1), description());
  assert.deepEqual(decodeNote(Uint8Array.of(0x84, 2)), { op: Op.Play, result: 2 });
  assert.equal(decodeNote(chunks[0]), null);
});

// ---- the log

test('the example log reads whole', () => {
  const log = readLog(example('drive.oet'));
  const [part] = log.parts;
  assert.equal(log.parts.length, 1);
  assert.equal(log.skipped, 0);
  assert.equal(log.info.title, 'Idle, then a pull');
  assert.deepEqual(channel(part, 'engine.rpm').values, [820, 835, 1900, 2600]);
  assert.deepEqual(channel(part, 'mixture.lambda').values, [0.901, null, 0.8364, 0.8041]);
  assert.deepEqual(channel(part, 'example.com/knock_level'), { timeMs: [61010], values: [12] });
  assert.equal(realTime(part, 61000).toISOString(), '2026-12-22T00:59:59.940Z');
});

test('a log cut off anywhere keeps every whole line before the cut', () => {
  const text = example('drive.oet');
  const first = text.indexOf('\n') + 1;
  for (let cut = first; cut < text.length; cut++) {
    const whole = text.slice(0, cut).split('\n').slice(0, -1).filter((l) => l.startsWith('[1,')).length;
    const got = readLog(text.slice(0, cut)).parts[0].streams.get(1).timeMs.length;
    assert.ok(got === whole || got === whole + 1, `cut at ${cut}`);
  }
  assert.deepEqual(checkLog(text.slice(0, -5)), []);
});

test('a device that repeats its description changes nothing; one that restarts begins another part', () => {
  const d = JSON.stringify(description());
  const same = readLog([d, '[1,1000,800,1]', d, '# noise', 'garb{age', '[1,1050,810,1]'].join('\n'));
  assert.equal(same.parts.length, 1);
  assert.equal(same.skipped, 1);
  const next = JSON.stringify({ ...description(), run: 42 });
  const restarted = readLog([d, '[1,1000,800,1]', '{"clock":{"t":1000,"utc":"2026-12-22T01:00:00Z"}}', next, '[1,60000,810,1]'].join('\n'));
  assert.equal(restarted.parts.length, 2);
  assert.equal(realTime(restarted.parts[1], 60000), null, 'the old clock says nothing about the new one');
});

test('a later setup line changes only the sections in it', () => {
  const log = readLog(`${example('drive.oet')}{"setup":{"fuel":{"stoich":14.7},"vehicle":null}}\n`);
  assert.deepEqual(log.setup.fuel, { stoich: 14.7 });
  assert.equal(log.setup.carburetors[0].model, '4150');
  assert.ok(!('vehicle' in log.setup));
});

test('calculated channels are straight lines, with nothing beyond the points unless clamped', () => {
  const points = [[0.5, 0], [2.5, 50], [4.5, 200]];
  assert.deepEqual([0.5, 1.5, 3.5, 4.5, 4.6, 0.4, null].map((x) => calculate({ points }, x)), [0, 25, 125, 200, null, null, null]);
  assert.deepEqual([0.4, 4.6].map((x) => calculate({ points, outside: 'clamp' }, x)), [0, 200]);
});

// ---- extending it, and mistakes

test('own channels, keys and records all pass', () => {
  const d = description();
  d.streams[1].channels.push({ id: 'example.com/engine.something_new', unit: 'kPa', type: 'i16', somethingNew: 1 });
  assert.deepEqual(checkLine(d), []);
  const own = '{"example.com/lap":{"t":61100,"lap":2}}\n';
  assert.deepEqual(checkLog(example('drive.oet') + own), []);
  assert.equal(readLog(example('drive.oet') + own).skipped, 0);
});

test("the specification's examples of extensions are all in the example log, which reads whole", () => {
  const text = example('extensions.oet');
  assert.deepEqual(checkLog(text), []);
  const spec = readFileSync(new URL('../SPEC.md', import.meta.url), 'utf8');
  const section = spec.slice(spec.indexOf('## Extending the format'), spec.indexOf('## Rules for readers'));
  const shown = [...section.matchAll(/^```json\n([\s\S]*?)\n```/gm)].map((m) => JSON.stringify(JSON.parse(m[1])));
  assert.equal(shown.length, 10);
  for (const s of shown) assert.ok(text.includes(s), s);

  const log = readLog(text);
  const [part] = log.parts;
  assert.equal(log.skipped, 0);
  assert.deepEqual(channel(part, 'example.com/knock_level.2').values, [9, null, 11, 10]);
  assert.equal(beyond(setupAt(part), 'example.com/knock_level', 41), 'above');
  assert.equal(part.events[0].type, 'example.com/lap');
  assert.deepEqual(log.records.map((r) => Object.keys(r)), [['example.com/knock_map']]);
  const ext = (t) => setupAt(part, t).ext;
  assert.deepEqual([ext(61000), ext(61200)].map((e) => [e['example.com'].tireDiameterMm, e['example.org'].session]), [[660, 'Practice 2'], [680, 'Practice 2']]);
});

test('a name that is neither standard nor under a domain is refused, but still read', () => {
  const d = (...ids) => ({ oet: '0.3', run: 1, streams: [{ id: 1, channels: ids.map((id) => ({ id, unit: 'rpm' })) }] });
  assert.deepEqual(checkLine({ ...d('engine.speed'), registry: 99 }), [], 'a newer registry may have it');
  assert.match(checkLine(d('engine.speed')).join(), /engine\.speed isn't a standard channel/);
  assert.match(checkLine(d('engine.speed.2')).join(), /isn't a standard channel/);
  assert.deepEqual(checkLine(d('engine.rpm', 'engine.rpm.2', 'example.com/speed', 'example.com/speed.2')), []);
  const calculated = { ...d('engine.rpm'), calculated: [{ id: 'engine.speed', unit: 'rpm', from: 'engine.rpm', points: [[0, 0], [1, 1]] }] };
  assert.match(checkLine(calculated).join(), /engine\.speed isn't a standard channel/);
  const log = readLog(`${JSON.stringify(d('engine.speed'))}\n[1,0,800]\n`);
  assert.deepEqual(channel(log.parts[0], 'engine.speed').values, [800]);
});

test('every standard channel has a listed unit and one name, and no two share a VSS signal', () => {
  const { channels, units } = load('registry.json');
  assert.equal(new Set(channels.map((c) => c.id)).size, channels.length);
  for (const c of channels) assert.ok(c.unit in units, c.id);
  const vss = channels.flatMap((c) => c.vss ?? []);
  assert.equal(new Set(vss).size, vss.length);
  for (const v of vss) assert.match(v, /^Vehicle(\.[A-Z][A-Za-z]*)+$/);
});

test('a version or a required feature this reader lacks stops it', () => {
  assert.ok(canRead({ oet: '0.3.3' }));
  assert.ok(canRead({ oet: '0.2' }));
  assert.ok(!canRead({ oet: '0.4' }));
  assert.ok(!canRead({ oet: '0.3', requires: ['encrypted'] }));
  assert.ok(!canRead({ oet: '0.3', requires: 'encrypted' }));
  assert.throws(() => readLog('{"oet":"0.4","streams":[]}'), /0\.4/);
});

test('mistakes are caught', () => {
  const wrong = (edit) => {
    const d = description();
    edit(d);
    return checkLine(d).join('\n');
  };
  assert.match(wrong((d) => { d.streams[0].channels[0].unit = 'Hz'; }), /must be in rpm/);
  assert.match(wrong((d) => { d.streams[0].channels[0].id = 'RPM'; }), /pattern/);
  assert.match(wrong((d) => { d.streams[1].id = 1; }), /listed twice/);
  assert.match(wrong((d) => { d.streams[1].channels[0].id = 'engine.rpm'; }), /listed twice/);
  assert.match(wrong((d) => { d.calculated[0].from = 'input.voltage.2'; }), /no stream sends/);
  assert.match(wrong((d) => { d.ext = { mine: {} }; }), /property name/);
  assert.match(checkLog(example('drive.oet').replace('[1,61050,835,null]', '[1,61050,835]')).join(), /line 6: stream 1 has 2 channels, this sample 1 values/);
  assert.match(checkLog('[1,0,1]\n').join(), /before any description/);
});

test('the Arduino example describes itself correctly', () => {
  const ino = example('arduino/arduino.ino');
  const piece = (name) => {
    const from = ino.indexOf('PROGMEM', ino.indexOf(name));
    return [...ino.slice(from, ino.indexOf('";', from) + 1).matchAll(/"((?:\\.|[^"\\])*)"/g)].map((m) => JSON.parse(`"${m[1]}"`)).join('');
  };
  const d = JSON.parse(`${piece('kStart')}7${piece('kRest')}`);
  assert.deepEqual(checkLine(d), []);
  assert.equal([...ino.matchAll(/^  printReading\(/gm)].length, d.streams[0].channels.length, 'a reading for each channel');
});

test('sampleBytes is what the README says a device can count on', () => assert.equal(sampleBytes(description().streams[0]), 4));

test('logs joined end to end are each their own, and lines the reader does not know are kept', () => {
  const log = (id, rpm) => [{ oet: '0.3', run: 1, streams: [{ id: 1, channels: [{ id: 'engine.rpm', unit: 'rpm' }] }] }, { log: { id } }, { 'example.com/lap': { n: rpm } }, [1, 0, rpm], [1, 40, rpm]].map((l) => `${JSON.stringify(l)}\n`).join('');
  const text = log('a', 800) + log('b', 900) + log('c', 1000);
  assert.deepEqual(checkLog(text), []);
  const logs = readLogs(text);
  assert.deepEqual(logs.map((l) => [l.info.id, l.parts.length, channel(l.parts[0], 'engine.rpm').values, l.records]), [['a', 800], ['b', 900], ['c', 1000]].map(([id, n]) => [id, 1, [n, n], [{ 'example.com/lap': { n } }]]));
  assert.equal(readLog(text).info.id, 'a');
  // One with no samples keeps its description, the same as the next one's or not.
  const empty = log('a', 800).split('\n').slice(0, 2).join('\n');
  assert.deepEqual(readLogs(`${empty}\n${log('b', 900)}`).map((l) => l.parts.length), [1, 1]);
});

// ---- what a review of 0.2 broke

const two = (run, ids = ['engine.rpm', 'intake.map']) => ({ oet: '0.3', run, streams: [{ id: 1, channels: ids.map((id) => ({ id, unit: id === 'engine.rpm' ? 'rpm' : 'kPa' })) }] });
const text = (...lines) => lines.map((l) => `${typeof l === 'string' ? l : JSON.stringify(l)}\n`).join('');
const rpms = (part) => part.streams.get(1).columns['engine.rpm'];

test('a sample with a value missing or added is skipped, not read in the wrong places', () => {
  const log = readLog(text(two(1), [1, 100, 800, 40], [1, 150, 41], [1, 200, 810, 40, 9], [1, 250, 820, 'x'], [1, 300, 830, 40]));
  assert.deepEqual(rpms(log.parts[0]), [800, 830]);
  assert.equal(log.skipped, 3);
});

test('a cut-off line does not swallow the description written straight after it', () => {
  const log = readLog(`${text(two(1), [1, 100, 800, 40])}[1,150,81${text(two(2, ['intake.map', 'engine.rpm']), [1, 20, 41, 900])}`);
  assert.deepEqual(log.parts.map(rpms), [[800], [900]]);
});

test('a damaged or newer description hides what follows it, and nothing else', () => {
  const swapped = JSON.stringify(two(2, ['intake.map', 'engine.rpm']));
  for (const bad of [swapped.slice(0, -9), swapped.replace('"streams"', '"strea'), { ...two(2), oet: '0.9' }, { oet: '0.3', run: 2 }, { ...two(2), streams: [{ id: 1 }] }, { ...two(2), requires: 'x' }, two(2, ['engine.rpm', 'engine.rpm']), { ...two(2), streams: [...two(2).streams, ...two(2, ['example.com/a']).streams] }]) {
    const log = readLog(text(two(1), [1, 100, 800, 40], bad, [1, 200, 41, 900], '{"event":{"t":200,"type":"mark"}}', two(3), [1, 300, 820, 40]));
    assert.deepEqual(log.parts.map(rpms), [[800], [820]], JSON.stringify(bad));
    assert.equal(log.unread.length, 1);
    assert.equal(log.parts[0].events.length, 0);
  }
});

test('a restart is seen however long the device had been on', () => {
  const log = readLog(text(two(1), [1, 1000, 800, 40], { clock: { t: 1000, utc: '2026-01-01T00:00:00Z' } }, two(2), [1, 60000, 900, 40]));
  assert.equal(log.parts.length, 2);
  assert.equal(realTime(log.parts[1], 60000), null);
});

test('a sensor added part-way through a run keeps the clock', () => {
  const log = readLog(text(two(1), [1, 1000, 800, 40], { clock: { t: 1000, utc: '2026-01-01T00:00:00Z' } }, two(1, ['engine.rpm']), [1, 2000, 900]));
  assert.equal(log.parts.length, 2);
  assert.equal(realTime(log.parts[1], 2000).toISOString(), '2026-01-01T00:00:01.000Z');
});

test('repeats and a single wrong time are dropped, and the run stays whole', () => {
  const at = (...times) => readLog(text(two(1), ...times.map((t) => [1, t, t, 40]))).parts.map((p) => p.streams.get(1).timeMs);
  assert.deepEqual(at(100, 1500, 200, 250), [[100, 200, 250]], 'one too late');
  assert.deepEqual(at(100, 150, 20, 200), [[100, 150, 200]], 'one too early');
  assert.deepEqual(at(900, 950, 1000, 950, 1000, 1050), [[900, 950, 1000, 1050]], 'playback resumed');
  assert.deepEqual(at(900, 1000, 950, 1000, 1050), [[900, 950, 1000, 1050]], 'one lost, then played back');
});

test('each run keeps the setup it was driven with', () => {
  const jets = (size) => ({ carburetors: [{ parts: [{ part: 'main_jet', size }] }] });
  const log = readLog(text(two(1), { setup: { ...jets('64'), fuel: { stoich: 14.7 } } }, [1, 100, 800, 40], { setup: { t: 500, ...jets('65') } }, [1, 600, 800, 40], two(2), { setup: jets('66') }, [1, 10, 800, 40], { setup: { run: 1, fuel: { stoich: 14.1 } } }));
  const size = (part, t) => setupAt(part, t).carburetors[0].parts[0].size;
  assert.deepEqual([size(log.parts[0], 100), size(log.parts[0], 600), size(log.parts[1])], ['64', '65', '66']);
  assert.deepEqual(log.parts.map((p) => setupAt(p).fuel.stoich), [14.1, 14.7]);
  assert.equal(log.setup.carburetors[0].parts[0].size, '66');
});

test('a checksum catches a garbled line; once a device sends them, a line without one is not trusted', () => {
  assert.equal(checked('[1,61000,820,2.5]').slice(-3), '*3F');
  const lines = [two(1), [1, 100, 800, 40], [1, 150, 810, 40]].map((l) => checked(JSON.stringify(l)));
  const log = readLog(text(...lines, lines[2].replace('150', '160'), '[1,170,810,40]', checked('[1,200,820,40]')));
  assert.deepEqual(rpms(log.parts[0]), [800, 810, 820]);
  assert.equal(log.skipped, 2);
  assert.deepEqual(checkLog(text(...lines)), []);
  assert.match(checkLog(text(...lines, '[1,170,810,40]')).join(), /no checksum/);
});

test('a stream with a number type from a later version is left out, and the others read', () => {
  const d = description();
  d.streams[1].channels[0].type = 'u24';
  assert.equal(decodeFrame(d, Uint8Array.of(2, 1, 0, 0, 0, 0, 0, 0, 1, 2, 3)), null);
  assert.equal(decodeFrame(d, encodeFrames(description(), 1, [sample(7, 1000, 820, 2.5)], 20)[0]).length, 1);
});

test('units, positions, parts, events and lines are standard or under a domain', () => {
  const c = (edit) => checkLine({ ...two(1), streams: [{ id: 1, channels: [{ id: 'example.com/boost', unit: 'kPa', ...edit }] }] }).join();
  for (const position of ['left', 'bank 2', 'cylinder 3', 'front primary', 'bank 1 upstream', 'example.com/port_2']) assert.equal(c({ position }), '', position);
  for (const position of ['Left', 'left bank', 'bank', 'by the heater']) assert.match(c({ position }), /standard position/, position);
  assert.match(c({ unit: 'PSI' }), /PSI isn't a standard unit/);
  assert.equal(c({ unit: 'example.com/clicks' }), '');
  const part = (p) => checkLine({ setup: { carburetors: [{ position: 'front', parts: [p] }] } }).join();
  assert.equal(part({ part: 'idle_mixture_screw', value: 1.5, unit: 'turn' }), '');
  assert.match(part({ part: 'Main Jet', size: '64' }), /example\.com\/main_jet/);
  assert.match(checkLine({ event: { t: 1, type: 'marker' } }).join(), /standard event/);
  assert.match(checkLine({ lap: 1 }).join(), /"lap" line/);
  assert.match(checkLine({ ...two(1), run: undefined }).join(), /run/);
  assert.match(checkLog(text(two(1), [1, 100, 1, 1], [1, 50, 1, 1])).join(), /must rise/);
});

test('an event can last, and is written once it ends', () => {
  const pull = { t: 100, type: 'pull', durationMs: 100 };
  const lines = text(two(1), [1, 50, 800, 40], [1, 100, 2000, 90], [1, 200, 3000, 95], [1, 250, 900, 40], { event: pull }, [1, 300, 850, 40]);
  assert.deepEqual(checkLog(lines), []);
  const log = readLog(lines);
  assert.equal(log.skipped, 0);
  assert.deepEqual(log.parts[0].events, [pull]);
  const { timeMs, values } = channel(log.parts[0], 'engine.rpm');
  assert.deepEqual(values.filter((_, i) => timeMs[i] >= pull.t && timeMs[i] <= pull.t + pull.durationMs), [2000, 3000]);
  for (const durationMs of [-1, '8 s', null]) assert.match(checkLine({ event: { ...pull, durationMs } }).join(), /durationMs must be/, String(durationMs));
});

test('the examples in the spec, the README, the home page and the Arduino sketch pass the checker', () => {
  const file = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
  const blocks = (name, kind) => [...file(name).matchAll(new RegExp(`\\n\`\`\`${kind}\\n(.*?)\\n\`\`\``, 'gs'))].map((m) => m[1]);
  // One block is a channel by itself, not a line.
  const lines = blocks('SPEC.md', 'json').map((b) => JSON.parse(b)).filter((d) => !d.id);
  assert.ok(lines.length >= 4);
  for (const d of lines) assert.deepEqual(checkLine(d), [], JSON.stringify(d));
  assert.deepEqual(checkLog(blocks('README.md', 'text')[0]), []);
  // The long log in the spec has its first line cut short.
  for (const l of blocks('SPEC.md', 'text')[0].split('\n').slice(1)) assert.deepEqual(checkLine(JSON.parse(l)), [], l);
  const page = file('site/index.html').match(/id="description">(.*?)<\/ol>/s)[1].replace(/<span[^>]*>\d*<\/span>|<[^>]+>/g, '').replace('{{version}}', '0.3');
  const sketch = [...file('examples/arduino/arduino.ino').match(/kStart\[\].*?unsigned long/s)[0].matchAll(/"((?:\\.|[^"\\])*)"/g)].map((m) => JSON.parse(`"${m[1]}"`));
  for (const d of [page, sketch.toSpliced(1, 0, '1').join('')].map((t) => JSON.parse(t))) {
    assert.deepEqual(checkLine(d), []);
    for (const s of d.streams) assert.ok(staleAfter(s), 'says when it goes stale');
  }
});

test('everything the reference code exports has a type', async () => {
  const types = readFileSync(new URL('../oet.d.mts', import.meta.url), 'utf8');
  for (const name of Object.keys(await import('../oet.mjs'))) assert.match(types, new RegExp(`^export (const|function|class) ${name}\\b`, 'm'), name);
});

test('a 0.2 log still opens, by its own rule for restarts', () => {
  const { run, ...old } = { ...two(1), oet: '0.2' };
  assert.equal(readLog(text(old, [1, 100, 800, 40], [1, 100, 805, 40], [1, 20, 900, 40])).parts.length, 2);
});

test('a reading goes stale when its stream says, or by its pace', () => {
  assert.deepEqual([{ staleMs: 3000 }, { everyMs: 50 }, { everyMs: 1000 }, { everyMs: 50, staleMs: 500 }, {}].map(staleAfter), [3000, 2000, 5000, 500, null]);
});

test('limits warn past them, and a low one waits for a running engine', () => {
  const setup = { limits: { 'engine.oil_pressure': { below: 100, above: 600 } } };
  const oil = (value, rpm) => beyond(setup, 'engine.oil_pressure', value, rpm);
  assert.deepEqual([oil(99, 800), oil(100, 800), oil(600, 800), oil(601, 0), oil(0, 0), oil(0), oil(null, 800)], ['below', null, null, 'above', null, 'below', null]);
  assert.equal(beyond(setup, 'engine.coolant_temp', 200), null);
  assert.equal(beyond(null, 'engine.oil_pressure', 0), null);
});

test('limits and gauge ends that make no sense are caught', () => {
  const limits = (l) => checkLine({ setup: { limits: l } }).join();
  assert.equal(limits({ 'engine.oil_pressure': { below: 100 }, 'mixture.lambda.2': { above: 1.1 }, 'example.com/knock_level': { above: 40 } }), '');
  assert.equal(limits(null), '');
  assert.match(limits({ 'engine.oil': { below: 100 } }), /standard channel/);
  assert.match(limits({ 'engine.oil_pressure': { below: 600, above: 100 } }), /no reading that is fine/);
  assert.notEqual(limits({ 'engine.oil_pressure': {} }), '');
  const c = (edit) => checkLine({ ...two(1), streams: [{ id: 1, channels: [{ id: 'engine.rpm', unit: 'rpm', ...edit }] }] }).join();
  assert.equal(c({ min: 0, max: 6000 }), '');
  assert.match(c({ min: 6000, max: 0 }), /min must be less/);
});
