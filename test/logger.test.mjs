// Runs starter/tools/logger.py as a person would, against a pretend logger: over a socket for USB, and test/logger/bleak for Bluetooth.
// Its first run installs packages, so on your own computer this runs only once you have used the tool.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { channel, command, decodeFrame, DocumentReader, documentChunks, encodeFrames, Op, readLog } from '../oet.mjs';
import { checkLog } from '../tools/schema.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const tools = join(root, 'starter/tools');
const used = existsSync(tools) && readdirSync(tools).some((f) => f.startsWith('.venv'));

const description = {
  oet: '0.3', run: 7, layout: 3, device: { make: 'Example', model: 'Pretend' }, simulated: true,
  streams: [{ id: 1, everyMs: 50, channels: [{ id: 'engine.rpm', unit: 'rpm', type: 'u16' }, { id: 'input.voltage', unit: 'V', type: 'u16', scale: 0.001 }, { id: 'engine.coolant_temp', unit: 'degC', type: 'f32' }] }],
  calculated: [{ id: 'mixture.lambda', unit: 'lambda', from: 'input.voltage', points: [[0.5, 0.578], [4.5, 1.224]] }],
};
const plain = { ...description, layout: undefined, streams: description.streams.map((s) => ({ ...s, channels: s.channels.map(({ id, unit }) => ({ id, unit })) })) };

describe('the logger tool', { skip: used || process.env.CI ? false : 'run starter/tools/logger.py once first' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'oet-logger-'));
  after(() => rmSync(dir, { recursive: true, force: true }));

  const run = (args, env = {}, program = 'logger.py') => new Promise((resolve) => {
    const child = spawn(process.platform === 'win32' ? 'python' : 'python3', [join(tools, program), ...args], { cwd: dir, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', COLUMNS: '120', ...env } });
    let out = '';
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text) => { out += text; });
    child.on('close', (code) => resolve({ code, out }));
  });
  /** A logger on a socket: it sends these lines once it's asked for its description. */
  const usb = async (lines, name) => {
    const server = createServer((socket) => socket.on('error', () => {}).once('data', () => socket.write(lines.join('\r\n') + '\r\n')));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const done = await run(['usb', `socket://127.0.0.1:${server.address().port}`, '--seconds', '1', '--save', name]);
    server.close();
    return done;
  };
  const saved = (name) => {
    const text = readFileSync(join(dir, name), 'utf8');
    return { problems: checkLog(text), parts: readLog(text).parts };
  };

  // GitHub's computers have no Bluetooth, so this only shows that each system's own calls load, and that it ends with a reason.
  test('the simulator says why, where it has no Bluetooth to use', { skip: process.env.CI ? false : 'on your own computer it might start' }, async (t) => {
    const { code, out } = await run(['--no-page', '--setup', join(dir, 'sensors.json')], {}, 'simulator.py');
    t.diagnostic(out);
    assert.notEqual(code, 0);
    assert.match(out, /Bluetooth/);
    assert.doesNotMatch(out, /Traceback/);
  });

  /** The simulator's ESP32 on a socket. `hear` gets each line that isn't a greeting, and a way to say one back. */
  const board = async (args, { version = 2, hear = () => {}, greet = true } = {}) => {
    const sum = (text) => `${text}*${[...Buffer.from(text)].reduce((a, b) => a ^ b, 0).toString(16).toUpperCase().padStart(2, '0')}`;
    const lines = [];
    const server = createServer((socket) => {
      let rest = '', on = false;
      const say = (text) => socket.write(`${sum(text)}\r\n`);
      const hello = () => say(`H ${version} ${on ? 'on' : 'off'} ${on ? 1 : 0}${version > 1 ? ' 1' : ''}`);
      socket.write('ets Jul 29 2019\r\nH 9 on 9*00\r\n');
      socket.on('error', () => {}).setEncoding('utf8').on('data', (text) => {
        const whole = (rest + text).split('\n');
        rest = whole.pop();
        for (const line of whole) {
          const said = line.slice(0, -3);
          assert.equal(line, sum(said));
          lines.push(said);
          if (said[0] === 'N') on = true;
          if (said[0] === 'X') on = false;
          if ('?NX'.includes(said[0])) greet && hello();
          else hear(said, say, () => { server.close(); socket.destroy(); });
        }
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const done = await run(['--no-page', '--setup', join(dir, 'board.json'), '--board', `socket://127.0.0.1:${server.address().port}`, ...args], {}, 'simulator.py');
    server.close();
    return { ...done, lines };
  };

  test('the simulator sends through a board on USB', async () => {
    const reader = new DocumentReader(Op.Describe);
    const frames = [];
    let got, asked = false;
    const { code, out, lines } = await board(['--pin', '101010', '--name', 'Bench'], {
      hear(line, say, unplug) {
        const [kind, number, ...rest] = line.split(' ');
        // The first is refused, as when the radio is full, so an answer has to come again.
        say(`${kind === 'C' && !asked ? '-' : '+'} ${number}`);
        if (kind === 'L') {
          if (!frames.length) say(`W 3 20 ${Buffer.from(command(Op.Describe)).toString('hex')}`);
          frames.push(Buffer.from(rest[0], 'hex'));
        } else if (!asked) {
          asked = true;
        } else {
          assert.equal(rest[0], '3');
          got ??= reader.chunk(Buffer.from(rest[1], 'hex'));
        }
        if (got && frames.length > 20) unplug();
      },
    });
    assert.equal(lines.find((l) => l[0] === 'N'), 'N 101010 Bench');
    assert.equal(got?.simulated, true, out);
    assert.equal(got.streams[0].everyMs, 40);
    assert.ok(frames.every((f) => f.length <= 20 && decodeFrame(got, f)), out);
    assert.equal(code, 1);
    assert.match(out, /was unplugged/);
  });

  test('the simulator says when a board has no program, or another version of it', async () => {
    const [silent, old] = await Promise.all([board([], { greet: false }), board([], { version: 1 })]);
    assert.match(silent.out, /doesn't answer.*--load-board/s);
    assert.match(old.out, /another version/);
    for (const { code } of [silent, old]) assert.equal(code, 1);
  });

  test('saves what comes over USB as a valid log, from the first whole description', async () => {
    const first = JSON.stringify(plain);
    const { code, out } = await usb(['ets Jul 29 2019', first.slice(0, 60) + first.slice(90), '[1,950,1,1,1]', first, '[1,1000,820,2.5,88]', '[1,1050,830,null,88.5]', first, '[1,1200,0,2.6,89]'], 'usb.oet');
    assert.equal(code, 0, out);
    assert.match(out, /3 samples, 2 lost/);
    assert.match(out, /Example Pretend.*made-up readings/);
    const { problems, parts } = saved('usb.oet');
    assert.deepEqual(problems, []);
    assert.deepEqual(channel(parts[0], 'engine.rpm'), { timeMs: [1000, 1050, 1200], values: [820, 830, 0] });
  });

  test('says when lines are damaged, and keeps them', async () => {
    const { code, out } = await usb([JSON.stringify(plain), '[1,1000,820,2.5,88]', '[1,1050,83', '{"event":{"t":1060,"type":"fault","text":"Samples lost: 4"}}'], 'damaged.oet');
    assert.equal(code, 1, out);
    assert.match(out, /1 lines couldn't be read/);
    assert.match(out, /Samples lost: 4/);
    assert.match(readFileSync(join(dir, 'damaged.oet'), 'utf8'), /\[1,1050,83\n/);
  });

  test('saves what comes over Bluetooth as the same log, across a lost connection', async () => {
    const sample = (seq, timeMs, ...values) => ({ stream: 1, seq, timeMs, values });
    const connection = (...samples) => [
      ...[...documentChunks(Op.Describe, description, 100)].map((bytes) => ['86dbd266', bytes]),
      ...encodeFrames(description, 1, samples, 60).map((bytes) => ['e7cb02a3', bytes]),
    ].map(([to, bytes]) => ({ to, hex: Buffer.from(bytes).toString('hex') }));
    writeFileSync(join(dir, 'packets.json'), JSON.stringify({ connections: [
      connection(sample(65535, 1000, 820, 2.5, 88.25), sample(0, 1050, 830, null, null), sample(1, 1100, 0, 0.001, -5.5), sample(3, 1200, 840, 2.6, 90)),
      connection(sample(200, 11000, 900, 2.7, 91)),
    ] }));
    const { code, out } = await run(['bluetooth', '--seconds', '2', '--save', 'bluetooth.oet'], { PYTHONPATH: join(root, 'test/logger'), PRETEND: join(dir, 'packets.json') });
    assert.equal(code, 0, out);
    assert.match(out, /5 samples, 1 lost/);
    const { problems, parts } = saved('bluetooth.oet');
    assert.deepEqual(problems, []);
    assert.equal(parts.length, 1);
    assert.deepEqual(channel(parts[0], 'engine.rpm'), { timeMs: [1000, 1050, 1100, 1200, 11000], values: [820, 830, 0, 840, 900] });
    assert.deepEqual(channel(parts[0], 'input.voltage').values, [2.5, null, 0.001, 2.6, 2.7]);
    assert.deepEqual(channel(parts[0], 'engine.coolant_temp').values, [88.25, null, -5.5, 90, 91]);
  });
});
