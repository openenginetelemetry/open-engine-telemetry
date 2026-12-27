// The code in the guides runs, and what it writes follows the format.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { channel, readLog } from '../oet.mjs';
import { checkLog } from '../tools/schema.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'oet-guides-'));
after(() => rmSync(dir, { recursive: true }));
const without = (program) => spawnSync(program, ['--version']).error && !process.env.CI ? `needs ${program}` : false;

/** Builds a sketch against test/arduino and runs it. Gives back what it printed over USB. */
function run(sketch) {
  const to = join(dir, sketch);
  execFileSync('g++', ['-std=c++17', '-Wall', '-Wno-unused-variable', '-I', join(root, 'test/arduino'), `-DSKETCH="${join(root, 'guides', sketch, `${sketch}.ino`)}"`, join(root, 'test/arduino/run.cpp'), '-o', to]);
  return execFileSync(to, { cwd: dir, encoding: 'utf8' });
}
function engine(text) {
  assert.deepEqual(checkLog(text), []);
  const rpm = channel(readLog(text).parts[0], 'engine.rpm').values, lambda = channel(readLog(text).parts[0], 'mixture.lambda').values;
  assert.ok(rpm.length > 230, `${rpm.length} samples`);
  assert.equal(rpm[100], 3000);
  assert.equal(rpm.at(-1), 0, 'a stopped engine is 0');
  assert.ok(Math.abs(lambda[100] - 0.901) < 0.002, `lambda ${lambda[100]}`);
}

test('the ESP32 sketch prints a valid log over USB', { skip: without('g++') }, () => {
  const text = run('esp32-usb');
  engine(text);
  assert.equal(text.match(/"oet"/g).length, 3, 'the description comes again every five seconds');
});

test('the SD card sketch writes a valid log', { skip: without('g++') }, () => {
  assert.match(run('esp32-sd'), /Logging to \/drive-0041\.oet/);
  engine(readFileSync(join(dir, 'drive-0041.oet'), 'utf8'));
});

const python = (script, ...args) => execFileSync('python3', [join(root, 'guides/python', script), ...args], { encoding: 'utf8' });

test('the Python reader agrees with the reference reader', { skip: without('python3') }, () => {
  for (const [file, id] of [['drive.oet', 'mixture.lambda'], ['made-up-drive.oet', 'mixture.lambda'], ['extensions.oet', 'engine.rpm']]) {
    const path = join(root, 'examples', file), want = readLog(readFileSync(path, 'utf8')).parts.map((p) => channel(p, id)).filter(Boolean);
    const rows = python('read_oet.py', path, id).trim().split(/\r?\n/).slice(1).map((r) => r.split(','));
    assert.deepEqual(rows.map((r) => Number(r[1])), want.flatMap((c) => c.timeMs), file);
    want.flatMap((c) => c.values).forEach((v, i) => assert.ok(v === null ? rows[i][2] === '' : Math.abs(v - Number(rows[i][2])) < 1e-3, `${file} ${i}`));
  }
});

test('the CSV converter writes a valid log, with empty cells as no reading', { skip: without('python3') }, () => {
  const from = join(dir, 'log.csv'), to = join(dir, 'converted.oet');
  writeFileSync(from, 'Time (s),RPM,AFR,Coolant (F),Other\ns,rpm,afr,F,\n0,820,14.7,212,x\n0.1,835,,nan,x\n0.1,900,14.7,212,x\n0.2,2400,12.5,212,x\n');
  python('csv_to_oet.py', from, to);
  const text = readFileSync(to, 'utf8'), part = readLog(text).parts[0];
  assert.deepEqual(checkLog(text), []);
  assert.deepEqual(channel(part, 'engine.rpm'), { timeMs: [0, 100, 200], values: [820, 835, 2400] });
  assert.deepEqual(channel(part, 'mixture.lambda').values, [1, null, 0.8503]);
  assert.deepEqual(channel(part, 'engine.coolant_temp').values, [100, null, 100]);
});
