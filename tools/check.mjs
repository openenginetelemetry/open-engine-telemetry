// node tools/check.mjs FILE...   Checks logs (.oet, .oet.gz) and device descriptions (.json) against Open Engine Telemetry 0.3.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { checkLine, checkLog } from './schema.mjs';

const files = process.argv.slice(2);
if (!files.length) {
  console.error('usage: node tools/check.mjs FILE...');
  process.exit(2);
}
for (const file of files) {
  let found;
  try {
    const bytes = readFileSync(file);
    const text = (file.endsWith('.gz') ? gunzipSync(bytes) : bytes).toString('utf8');
    found = file.endsWith('.json') ? checkLine(JSON.parse(text)) : checkLog(text);
  } catch (e) {
    found = [e.message];
  }
  if (found.length) process.exitCode = 1;
  console.log(found.length ? `FAIL ${file}\n${found.slice(0, 20).map((p) => `  ${p}`).join('\n')}` : `ok   ${file}`);
}
