// The format as devices use it: one with several streams, and a lossy radio link.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeFrame, encodeFrames, line, readLog, sampleBytes } from '../oet.mjs';
import { checkLine, load } from '../tools/schema.mjs';

const hex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
/** The same numbers every run. */
const noise = (x) => (n) => (x = (x * 48271) % 2147483647) % n;

test("a device's Bluetooth frames and its log lines say the same", () => {
  const { description, frames, lines } = load('test/fixtures/three-streams.json');
  assert.deepEqual(checkLine(description), []);
  assert.equal(lines.length, description.streams.length);
  lines.forEach((saved, i) => {
    assert.deepEqual(checkLine(saved), []);
    const [frame] = decodeFrame(description, hex(frames[i]));
    assert.deepEqual([frame.stream, frame.timeMs, ...frame.values], saved);
  });
});

test('a drive streamed over a link that drops 5% of its packets logs everything that arrived, and shows what did not', () => {
  const channels = [
    { id: 'engine.rpm', unit: 'rpm', type: 'u16' },
    { id: 'mixture.lambda', unit: 'lambda', type: 'u16', scale: 0.0001 },
    { id: 'intake.map', unit: 'kPa', type: 'u16', scale: 0.1 },
    { id: 'electrical.battery', unit: 'V', type: 'u16', scale: 0.01 },
    { id: 'example.com/lean_angle', unit: 'deg', type: 'f32' },
  ];
  const description = { oet: '0.3', run: 1, layout: 1, streams: [{ id: 1, everyMs: 40, channels }] };
  assert.deepEqual(checkLine(description), []);
  const rand = noise(7);
  // Long enough that the 16-bit sequence wraps; a skipped 40 ms now and then; lambda missing for a stretch.
  let t = 1000;
  const sent = Array.from({ length: 70_000 }, (_, i) => ({
    stream: 1,
    seq: i & 0xffff,
    timeMs: (t += rand(200) ? 40 : 90),
    values: [700 + rand(5000), i % 9000 < 500 ? null : 0.7 + rand(6000) / 10000, 20 + rand(800) / 10, 12 + rand(250) / 100, rand(9000) / 100 - 45],
  }));
  // 182 bytes is an iPhone's usual packet.
  const frames = encodeFrames(description, 1, sent, 182);
  assert.ok(frames.length < sent.length / 5);
  assert.ok(frames.every((f) => f.length <= 182 && (f.length - 8) % sampleBytes(description.streams[0]) === 0));
  const got = frames.filter(() => rand(20)).flatMap((f) => decodeFrame(description, f));
  let missing = got[0].seq + ((sent.at(-1).seq - got.at(-1).seq) & 0xffff);
  got.forEach((s, i) => i && (missing += ((s.seq - got[i - 1].seq) & 0xffff) - 1));
  assert.ok(missing > 0);
  assert.equal(got.length + missing, sent.length);
  const saved = readLog([JSON.stringify(description), ...got.map(line)].join('\n')).parts[0].streams.get(1);
  const byTime = new Map(sent.map((s) => [s.timeMs, s.values]));
  assert.equal(saved.timeMs.length, got.length);
  channels.forEach((c, at) => {
    saved.timeMs.forEach((ms, i) => {
      const [x, y] = [byTime.get(ms)[at], saved.columns[c.id][i]];
      assert.ok(x === null ? y === null : Math.abs(x - y) <= (c.type === 'f32' ? 1e-5 : (c.scale ?? 1) / 2 + 1e-9), `${c.id}: ${y} is not ${x}`);
    });
  });
});
