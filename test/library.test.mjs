// Runs the Arduino library on this computer and reads what it sends with the reference code. Needs g++ or clang++.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { channel, decodeFrame, decodeNote, DocumentReader, Op, readLog, Result } from '../oet.mjs';
import { checkLine, checkLog } from '../tools/schema.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
// The compiler that Windows usually has comes without these.
const sanitize = process.platform === 'win32' ? [] : ['-fsanitize=address,undefined', '-fno-sanitize-recover'];
const compiler = ['g++', 'clang++'].find((c) => spawnSync(c, ['--version']).status === 0);

describe('the Arduino library', { skip: compiler || process.env.CI ? false : 'no C++ compiler here' }, () => {
  let dir;
  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'oet-'));
    execFileSync(compiler, ['-std=c++11', '-Wall', '-Wextra', '-Werror', ...sanitize, `-I${root}test/library`, `-I${root}arduino/src`, `${root}test/library/run.cpp`, `${root}arduino/src/OpenEngineTelemetry.cpp`, '-o', join(dir, 'run')], { stdio: 'inherit' });
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  const run = (...args) => {
    const { status, stdout, stderr } = spawnSync(join(dir, 'run'), args, { encoding: 'utf8' });
    assert.equal(status, 0, stderr);
    return { out: stdout.replaceAll('\r\n', '\n'), err: stderr };
  };
  const good = (text) => {
    assert.deepEqual(checkLog(text), []);
    const log = readLog(text);
    assert.equal(log.skipped, 0);
    return log;
  };

  for (const kind of ['text', 'sums'])
    test(`what it prints is a log${kind === 'sums' ? ', with a checksum on every line' : ''}`, () => {
      const { out } = run(kind);
      const log = good(out);
      const [part] = log.parts;
      const [engine, slow] = part.description.streams;
      assert.equal(engine.channels[1].name, 'Wideband "A" \\ out\tput');
      assert.deepEqual([engine.everyMs, slow.staleMs, slow.channels[0].ext, slow.channels[1].min], [50, 3000, { 'example.com': { probe: 'K' } }, -0.5]);
      assert.deepEqual(part.description.calculated, [{ id: 'mixture.lambda', unit: 'lambda', name: 'Wideband', from: 'input.voltage', outside: 'clamp', points: [[0.5, 0.578], [4.5, 1.224]] }]);
      assert.deepEqual(channel(part, 'engine.rpm'), { timeMs: [1000, 1050, 1100], values: [820, 0, null] });
      assert.deepEqual(channel(part, 'input.voltage').values, [2.5, null, null]);
      assert.deepEqual(channel(part, 'engine.coolant_temp').values, [88.25, -5.5, 0]);
      assert.deepEqual(channel(part, 'exhaust.temp').values, [650.444]);
      assert.deepEqual(part.events, [{ t: 1100, type: 'mark' }, { t: 1000, type: 'example.com/lap', durationMs: 80, text: 'Lap "2"' }]);
      assert.deepEqual(part.clock, { t: 1100, utc: '2026-12-22T01:00:00Z', estimated: true });
      assert.deepEqual(part.setup, { fuel: { stoich: 14.1 } });
      if (kind === 'sums') assert.ok(out.trim().split('\n').every((l) => /\*[0-9A-F]{2}$/.test(l)));
    });

  test('it describes itself at the start, when asked, and every five seconds, and keeps its pace', () => {
    const { out } = run('joining');
    const lines = out.trim().split('\n');
    const at = lines.flatMap((l, i) => (l[0] === '{' ? [i] : []));
    assert.deepEqual(at.map((i) => JSON.parse(lines[i + 1])[1]), [1000, 2000, 7000]);
    const { timeMs } = channel(good(out).parts[0], 'engine.rpm');
    assert.equal(timeMs.length, 220);
    assert.ok(timeMs.every((t, i) => !i || t - timeMs[i - 1] === 50));
  });

  test('a port with no room costs whole lines, and a fault says how many', () => {
    const [part] = good(run('full').out).parts;
    assert.deepEqual(part.events, [{ t: 1300, type: 'fault', durationMs: 150, text: 'Samples lost: 4' }]);
    assert.equal(channel(part, 'engine.rpm').timeMs.length, 16);
    assert.deepEqual(channel(good(run('full-at-start').out).parts[0], 'engine.rpm').values, [810], 'the description waits for room');
  });

  test('a mistake in the firmware shows in what it sends', () => {
    const [part] = good(run('mistakes').out).parts;
    assert.deepEqual(part.events, [{ t: 1000, type: 'fault', text: 'Firmware mistake: stream 1 has 3 channels, but was given 1 readings' }]);
    assert.deepEqual(channel(part, 'engine.rpm').values, [810]);
    assert.match(run('unbegun').out.trim(), /^# .*begin\(run\)/);
  });

  test('a clock that wraps is a new run', () => {
    const { out, err } = run('wrap');
    const { parts } = good(out);
    assert.deepEqual(parts.map((p) => p.description.run), [41, '41-1']);
    assert.deepEqual(parts.map((p) => channel(p, 'exhaust.temp').values), [[600], [602]]);
    assert.equal(err, 'new layout');
  });

  const packets = (text, kind) => text.split('\n').filter((l) => l.startsWith(kind)).map((l) => Uint8Array.from(Buffer.from(l.split(' ')[1], 'hex')));

  test('its Bluetooth packets read back, on the smallest link and a large one', () => {
    for (const room of [20, 244]) {
      const { out } = run('bluetooth', String(room));
      const control = packets(out, 'control');
      assert.ok(control.every((p) => p.length <= room));
      const reader = new DocumentReader(Op.Describe);
      const description = control.map((p) => reader.chunk(p)).find(Boolean);
      assert.deepEqual(checkLine(description), []);
      assert.deepEqual(description.streams[0].channels[2], { id: 'engine.coolant_temp', unit: 'degC', source: 'sender', type: 'i8', offset: 40 });
      assert.equal(description.streams[0].channels[1].scale, 0.001);
      assert.deepEqual(packets(out, 'live').map((p) => decodeFrame(description, p)[0]), [
        { stream: 1, seq: 0, timeMs: 1000, values: [820, 2.5, 88] },
        { stream: 1, seq: 1, timeMs: 1050, values: [null, null, null] },
        { stream: 1, seq: 2, timeMs: 1100, values: [65534, 0, 167] },
        { stream: 1, seq: 4, timeMs: 1200, values: [821, 0.001, -50] },
        { stream: 2, seq: 0, timeMs: 1010, values: [650.25, null] },
      ]);
      const list = new DocumentReader(Op.List);
      assert.deepEqual(control.map((p) => list.chunk(p)).find(Boolean), { logs: [] });
      assert.deepEqual(control.map(decodeNote).filter(Boolean), [
        { op: Op.DescribeLog, result: Result.NoSuchLog },
        { op: Op.Play, result: Result.NoSuchLog },
        { op: Op.Stop, result: Result.Done },
        { op: 6, result: Result.BadCommand },
        { op: Op.Describe, result: Result.BadCommand },
        { op: 2, result: Result.BadCommand },
      ]);
    }
  });

  test('every number type keeps its one number for no reading, and holds the ends', () => {
    const { out } = run('types');
    const reader = () => new DocumentReader(Op.Describe);
    let r = reader();
    const descriptions = packets(out, 'control').flatMap((p) => {
      const d = r.chunk(p);
      if (d) r = reader();
      return d ?? [];
    });
    const values = packets(out, 'live').map((p, i) => decodeFrame(descriptions[i], p)[0].values);
    assert.deepEqual(values, [[null, 1e10, -1e10, 7], [null, 254, 0, 7], [null, 127, -127, 7], [null, 65534, 0, 7], [null, 32767, -32767, 7], [null, 4294967294, 0, 7], [null, 2147483647, -2147483647, 7]]);
  });

  test('its version is the same in both of its descriptions', () => {
    const version = JSON.parse(readFileSync(`${root}arduino/library.json`, 'utf8')).version;
    assert.match(readFileSync(`${root}arduino/library.properties`, 'utf8'), new RegExp(`^version=${version}$`, 'm'));
  });
});
