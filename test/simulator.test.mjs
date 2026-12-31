// Runs starter/tools/simulator.py with a pretend radio, test/simulator/run.py, and is the phone: it asks, listens and reads with oet.mjs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command, decodeFrame, decodeNote, DocumentReader, Op, Result } from '../oet.mjs';
import { checkLine } from '../tools/schema.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const registry = JSON.parse(readFileSync(join(root, 'registry.json'), 'utf8'));
const dir = mkdtempSync(join(tmpdir(), 'oet-simulator-'));
const running = new Set();
after(async () => {
  for (const child of running) child.kill();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

/** Starts it. `next` waits for a line it sends that fits. */
async function start(kind, file, ...lan) {
  const child = spawn(process.platform === 'win32' ? 'python' : 'python3', [join(root, 'test/simulator/run.py'), kind, join(dir, file), ...lan], { env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8' } });
  running.add(child);
  const waiting = new Set();
  let rest = '', wrong = '';
  child.stderr.setEncoding('utf8').on('data', (text) => { wrong += text; });
  child.stdout.setEncoding('utf8').on('data', (text) => {
    const lines = (rest + text).split('\n');
    rest = lines.pop();
    for (const line of lines) for (const hear of [...waiting]) hear(JSON.parse(line));
  });
  const next = (fits) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => { waiting.delete(hear); reject(new Error(`Nothing came. ${wrong}`)); }, 15_000);
    const hear = (line) => {
      const got = fits(line);
      if (!got) return;
      clearTimeout(timer);
      waiting.delete(hear);
      resolve(got);
    };
    waiting.add(hear);
  });
  const ended = new Promise((resolve) => child.on('close', (code) => { running.delete(child); resolve({ code, wrong }); }));
  const tell = (line) => child.stdin.write(`${JSON.stringify(line)}\n`);
  const hello = await Promise.race([Promise.all([next((l) => l.page && l), next((l) => l.service)]).then(([first]) => first), ended]);
  if (!hello.page) return { ended };
  const [address, key] = hello.page.split('#');
  const describeIt = async () => {
    const reader = new DocumentReader(Op.Describe);
    const got = next((l) => l.to === '86dbd266' && reader.chunk(Buffer.from(l.hex, 'hex')));
    tell({ write: Buffer.from(command(Op.Describe)).toString('hex') });
    return got;
  };
  return {
    hello, next, tell, address, key, describeIt, ended, child,
    /** Samples until `count` have come from each stream. */
    samples: async (description, count) => {
      const all = [];
      await next((l) => {
        if (l.to !== 'e7cb02a3') return false;
        const got = decodeFrame(description, Buffer.from(l.hex, 'hex'));
        if (got) all.push(...[got].flat());
        return description.streams.every((s) => all.filter((x) => x.stream === s.id).length >= count);
      });
      return all;
    },
    change: async (body, headers = {}) => {
      const answer = await fetch(`${address}change`, { method: 'POST', headers: { 'X-Key': key, ...headers }, body: JSON.stringify(body) });
      return { code: answer.status, ...await answer.json() };
    },
  };
}

describe('the simulator', () => {
  const ids = (description) => description.streams.flatMap((s) => s.channels.map((c) => c.id));
  const last = (description, samples, id) => {
    const stream = description.streams.find((s) => s.channels.some((c) => c.id === id));
    return samples.findLast((x) => x.stream === stream.id).values[stream.channels.findIndex((c) => c.id === id)];
  };
  const connect = async (sim) => { const description = await sim.describeIt(); sim.tell({ listen: true }); return description; };

  test('knows every standard channel by its name and unit', async () => {
    const sim = await start('sensors', 'names.json');
    assert.equal(sim.hello.registry, registry.revision);
    assert.deepEqual(sim.hello.standard, Object.fromEntries(registry.channels.map((c) => [c.id, [c.name, c.unit]])));
  });

  test('sends every standard sensor and one of its own, each in range, over the smallest link', async () => {
    const sim = await start('sensors', 'all.json');
    assert.equal((await sim.change({ do: 'all' })).sensors.length, registry.channels.length);
    assert.equal((await sim.change({ do: 'add', id: 'example.com/knock_level', name: 'Knock level', unit: 'V', low: 0, high: 0.05 })).code, 200);
    assert.equal((await sim.change({ do: 'add', id: 'exhaust.temp.2' })).code, 200);
    await sim.change({ do: 'engine', to: 'cruise' });
    const description = await connect(sim);
    assert.deepEqual(checkLine(description), []);
    assert.equal(description.simulated, true);
    assert.equal(ids(description).length, registry.channels.length + 2);
    const samples = await sim.samples(description, 2);
    for (const s of description.streams) for (const c of s.channels) {
      const value = last(description, samples, c.id);
      assert.ok(value >= c.min && value <= c.max, `${c.id} is ${value}`);
    }
    assert.ok(Math.abs(last(description, samples, 'engine.rpm') - 2200) < 60);
    assert.equal(last(description, samples, 'position.longitude'), -74.0445);
  });

  test('sweeps every sensor from its lowest reading to its highest', async () => {
    const sim = await start('sensors', 'sweep.json');
    await sim.change({ do: 'all' });
    await sim.change({ do: 'engine', to: 'sweep' });
    const seen = new Map();
    // A whole sweep takes 20 seconds.
    for (const end = Date.now() + 21_000; Date.now() < end; await new Promise((r) => setTimeout(r, 200))) {
      for (const s of (await sim.change({ do: 'engine', to: 'sweep' })).sensors) {
        const at = (s.now - s.low) / (s.high - s.low);
        const [low, high] = seen.get(s.id) ?? [1, 0];
        seen.set(s.id, [Math.min(low, at), Math.max(high, at)]);
      }
    }
    assert.equal(seen.size, registry.channels.length);
    for (const [id, [low, high]] of seen) assert.ok(low >= 0 && low < 0.01 && high > 0.99 && high <= 1, `${id} went from ${low} to ${high}`);
  });

  test('holds a reading, unplugs a sensor and loses samples when told to', async () => {
    const sim = await start('sensors', 'held.json');
    const description = await connect(sim);
    await sim.change({ do: 'hold', id: 'engine.rpm', at: 3210 });
    await sim.change({ do: 'plug', id: 'intake.map', in: false });
    await sim.samples(description, 1);
    const samples = await sim.samples(description, 2);
    assert.equal(last(description, samples, 'engine.rpm'), 3210);
    assert.equal(last(description, samples, 'intake.map'), null);
    await sim.change({ do: 'lose', percent: 60 });
    const first = (await sim.samples({ ...description, streams: description.streams.slice(0, 1) }, 12)).map((x) => x.seq);
    assert.ok(first.at(-1) - first[0] > first.length - 1, `no gap in ${first}`);
    // The next start has the same sensors.
    sim.child.kill();
    await sim.ended;
    const again = await start('sensors', 'held.json');
    const state = await again.change({ do: 'lose', percent: 0 });
    assert.deepEqual(state.sensors.filter((s) => s.held || !s.plugged).map((s) => s.id), ['engine.rpm', 'intake.map']);
  });

  test('goes back to how it first started', async () => {
    const sim = await start('sensors', 'reset.json');
    const plain = ({ sensors, engine, lose, away }) => ({ sensors: sensors.map(({ now, ...s }) => s), engine, lose, away });
    const first = plain(await sim.change({ do: 'lose', percent: 0 }));
    for (const body of [{ do: 'remove', id: 'engine.rpm' }, { do: 'all' }, { do: 'hold', id: 'intake.map', at: 50 }, { do: 'plug', id: 'intake.throttle', in: false }, { do: 'lose', percent: 30 }, { do: 'engine', to: 'full' }, { do: 'away' }]) await sim.change(body);
    assert.deepEqual(plain(await sim.change({ do: 'reset' })), first);
  });

  test('changes its layout with its sensors, and its run when it restarts', async () => {
    const sim = await start('sensors', 'layout.json');
    const before = await connect(sim);
    await sim.change({ do: 'remove', id: 'engine.rpm' });
    const after = await sim.describeIt();
    assert.notEqual(after.layout, before.layout);
    assert.equal(after.run, before.run);
    assert.ok(!ids(after).includes('engine.rpm'));
    const gone = sim.next((l) => l.service === false);
    const back = sim.next((l) => l.service === true);
    await sim.change({ do: 'restart' });
    await gone;
    await back;
    assert.notEqual((await sim.describeIt()).run, before.run);
  });

  test('answers what it has no drives for, and what it does not know', async () => {
    const sim = await start('sensors', 'control.json');
    const ask = async (hex) => {
      const got = sim.next((l) => l.to === '86dbd266' && Buffer.from(l.hex, 'hex'));
      sim.tell({ write: hex });
      return got;
    };
    const hex = (op) => Buffer.from(command(op)).toString('hex');
    assert.deepEqual(new DocumentReader(Op.List).chunk(await ask(hex(Op.List))), { logs: [] });
    assert.deepEqual(decodeNote(await ask(hex(Op.Play))), { op: Op.Play, result: Result.NoSuchLog });
    assert.deepEqual(decodeNote(await ask(hex(Op.Stop))), { op: Op.Stop, result: Result.Done });
    assert.deepEqual(decodeNote(await ask('01')), { op: 1, result: Result.BadCommand });
    assert.deepEqual(decodeNote(await ask(hex(9))), { op: 9, result: Result.BadCommand });
  });

  test('refuses what it cannot send, and says why', async () => {
    const sim = await start('sensors', 'refused.json');
    for (const [body, why] of [
      [{ do: 'add', id: 'knock' }, /under a web domain/],
      [{ do: 'add', id: 'engine.rpm' }, /there already/],
      [{ do: 'add', id: 'example.com/x', unit: '' }, /unit/],
      [{ do: 'add', id: 'example.com/x', unit: 'V', low: 5, high: 1 }, /above the lowest/],
      [{ do: 'hold', id: 'engine.rpm', at: 'fast' }, /isn't a number/],
      [{ do: 'hold', id: 'engine.oil_temp', at: 1 }, /isn't there/],
      [{ do: 'sing', id: 'engine.rpm' }, /doesn't know/],
    ]) {
      const { code, error } = await sim.change(body);
      assert.equal(code, 400);
      assert.match(error, why);
    }
    assert.equal((await sim.change({ do: 'restart' }, { 'X-Key': 'guess' })).code, 403);
    assert.equal((await fetch(`${sim.address}state`)).status, 403);
    const page = await (await fetch(sim.address)).text();
    for (const [, font] of page.matchAll(/url\(\/(fonts\/[^)]+)\)/g)) assert.equal((await fetch(sim.address + font)).status, 200, font);
    assert.equal((await fetch(`${sim.address}fonts/LICENSES.txt`)).status, 404);
  });

  test('opens its page to the network only when told to, and only with its link', async (t) => {
    const lan = Object.values(networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal)?.address;
    if (!lan) return t.skip('this computer is on no network');
    const share = async (sim, headers = { 'X-Key': sim.key }) => { const answer = await fetch(`${sim.address}share`, { headers }); return [answer.status, await answer.json()]; };
    const alone = await start('sensors', 'alone.json');
    assert.deepEqual(await share(alone), [200, {}]);
    await assert.rejects(fetch(alone.address.replace('127.0.0.1', lan), { signal: AbortSignal.timeout(2000) }));
    const open = await start('sensors', 'lan.json', lan);
    assert.equal(new URL(open.address).hostname, lan);
    assert.deepEqual(await share(open), [200, { link: open.hello.page, code: `<svg>${open.hello.page}</svg>` }]);
    assert.deepEqual(await share(open, {}), [403, {}]);
    assert.equal((await open.change({ do: 'restart' }, { 'X-Key': 'guess' })).code, 403);
  });

  test('replays a log, without its location', async () => {
    const lines = ['{"oet":"0.3","run":4,"streams":[{"id":1,"everyMs":50,"channels":[{"id":"input.voltage","unit":"V"},{"id":"position.latitude","unit":"deg"},{"id":"example.com/knock","unit":"V"}]}],"calculated":[{"id":"mixture.lambda","unit":"lambda","from":"input.voltage","points":[[0.5,0.578],[4.5,1.224]]}]}'];
    for (let i = 0; i < 40; i++) lines.push(`[1,${5000 + i * 50},${(1 + i / 100).toFixed(2)},51.5,null]`);
    lines.push('[1,7000,', '[1,7050,2.125,51.5,0.25]');
    writeFileSync(join(dir, 'replay.oet'), lines.join('\n'));
    const sim = await start('replay', 'replay.oet');
    const description = await connect(sim);
    assert.deepEqual(checkLine(description), []);
    assert.deepEqual(ids(description), ['input.voltage', 'example.com/knock']);
    assert.equal(description.calculated[0].id, 'mixture.lambda');
    const volts = (await sim.samples(description, 5)).map((x) => x.values[0]);
    assert.ok(volts.every((v, i) => v >= 1 && v <= 1.4 && (!i || v >= volts[i - 1])), `${volts}`);
    assert.match((await sim.change({ do: 'all' })).error, /replay/);
  });

  test('says when a log has nothing to send', async () => {
    writeFileSync(join(dir, 'empty.oet'), 'not a log\n');
    const { code, wrong } = await (await start('replay', 'empty.oet')).ended;
    assert.equal(code, 1);
    assert.match(wrong, /no readings/);
  });
});
