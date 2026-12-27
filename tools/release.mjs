// npm run release   Writes _release/arduino and _release/starter, each a whole project ready for a repository of its own.
// Arduino's Library Manager takes a library only from the top of a repository, and a starter has to stand alone too.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = join(root, '_release');
const skip = new Set(['.pio', '.vscode', '__pycache__', '.DS_Store']);

function copy(from, to) {
  mkdirSync(to, { recursive: true });
  cpSync(join(root, from), to, { recursive: true, filter: (path) => !skip.has(basename(path)) });
  for (const f of ['LICENSE', 'NOTICE']) cpSync(join(root, f), join(to, f));
}

rmSync(out, { recursive: true, force: true });
copy('arduino', join(out, 'arduino'));
copy('starter', join(out, 'starter'));
copy('arduino', join(out, 'starter/lib/OpenEngineTelemetry'));
console.log('_release/arduino and _release/starter are ready');
