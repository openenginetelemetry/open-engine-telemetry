// Checks the files named on the command line, for tools/check.mjs and for the npm package's command.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { green, red } from './color.mjs';

/** `usage` is the command as typed. */
export function checkFiles({ checkLine, checkLog }, usage) {
  const files = process.argv.slice(2);
  if (!files.length || files.some((f) => f.startsWith('--'))) {
    console.error(`usage: ${usage} FILE...\nChecks logs (.oet, .oet.gz) and device descriptions (.json) against Open Engine Telemetry 0.3.`);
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
    console.log(found.length ? `${red('FAIL')} ${file}\n${found.slice(0, 20).map((p) => `  ${p}`).join('\n')}` : `${green('ok')}   ${file}`);
  }
}
