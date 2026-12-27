// Packs the npm package, installs it somewhere else and uses it as a stranger would.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const shell = process.platform === 'win32';

test('the npm package installs with nothing else, reads a log and checks one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'oet-'));
  try {
    const npm = (...args) => execFileSync('npm', args, { cwd: dir, shell, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const [{ filename }] = JSON.parse(npm('pack', root, '--json').replace(/^[^[]*(?=\[\s*\{)/, ''));
    writeFileSync(join(dir, 'package.json'), '{"private":true,"type":"module"}');
    npm('install', '--offline', '--no-audit', '--no-fund', `./${filename}`);
    assert.equal(Object.keys(JSON.parse(npm('ls', '--all', '--json')).dependencies['open-engine-telemetry'].dependencies ?? {}).length, 0);

    writeFileSync(join(dir, 'use.mjs'), `import { readFileSync } from 'node:fs';
import { channel, readLog } from 'open-engine-telemetry';
import registry from 'open-engine-telemetry/registry.json' with { type: 'json' };
const log = readLog(readFileSync('node_modules/open-engine-telemetry/examples/drive.oet', 'utf8'));
console.log(channel(log.parts[0], 'engine.rpm').values.length, registry.channels[0].id);`);
    assert.equal(execFileSync(process.execPath, ['use.mjs'], { cwd: dir, encoding: 'utf8' }).trim(), '4 engine.rpm');

    writeFileSync(join(dir, 'bad.oet'), '{"oet":"0.3","run":1,"streams":[{"id":1,"channels":[{"id":"engine.speed","unit":"rpm"}]}]}\n[1,0,800]\n');
    const check = (file) => spawnSync(process.execPath, ['node_modules/open-engine-telemetry/tools/cli.mjs', file], { cwd: dir, encoding: 'utf8' });
    assert.equal(check('node_modules/open-engine-telemetry/examples/extensions.oet').status, 0);
    const bad = check('bad.oet');
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /engine\.speed isn't a standard channel/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
