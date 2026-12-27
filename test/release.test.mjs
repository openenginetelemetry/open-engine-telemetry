// The library and the starter each go to a repository of their own, so what they hold has to make sense there.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

test('each released project has its documents, and no link that leaves it', () => {
  execFileSync(process.execPath, [join(root, 'tools/release.mjs')]);
  for (const name of ['arduino', 'starter']) {
    const out = join(root, '_release', name);
    for (const f of ['README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'LICENSE', 'NOTICE']) assert.ok(existsSync(join(out, f)), `${name}/${f}`);
    for (const f of readdirSync(out, { recursive: true }).filter((p) => p.endsWith('.md'))) {
      for (const [, link] of readFileSync(join(out, f), 'utf8').matchAll(/\]\((?!https:|#)([^)#]+)/g)) {
        assert.ok(!link.startsWith('..') && existsSync(join(out, dirname(f), link)), `${name}/${f}: ${link}`);
      }
    }
  }
});
