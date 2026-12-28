import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import Ajv from 'ajv/dist/2020.js';
import standalone from 'ajv/dist/standalone/index.js';
import formats from 'ajv-formats';
import { checker } from './checker.mjs';

const read = (path) => readFileSync(new URL(path, new URL('../', import.meta.url)), 'utf8');
export const load = (path) => JSON.parse(read(path));
export const registry = load('registry.json');

const ajv = new Ajv({ allErrors: true, strictTypes: false, strictRequired: false, strictTuples: false, code: { source: true, esm: true } });
formats(ajv);
const validate = ajv.compile(load('schema/line.schema.json'));

export const { checkLine, checkLog } = checker(validate, registry);

/** The same validator as one JavaScript module a browser can load. What ajv would `require` goes in it. */
export function browserValidator() {
  const { resolve } = createRequire(import.meta.url);
  const license = readFileSync(resolve('ajv/package.json').replace('package.json', 'LICENSE'), 'utf8').trim();
  return `/* Made by ajv (https://ajv.js.org) from schema/line.schema.json. Parts of it are ajv's and ajv-formats', under this license:\n\n${license}\n*/\n${standalone.default(ajv, validate).replace(/require\("([^"]+)"\)/g, (_, name) => {
    const source = readFileSync(resolve(name), 'utf8').replace(/^\/\/# sourceMappingURL.*$/m, '');
    if (/=\s*require\(/.test(source)) throw new Error(`site: ${name} needs another module, and the browser has none`);
    return `(() => { const exports = {}; ${source}\nreturn exports; })()`;
  })}`;
}
