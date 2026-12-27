#!/usr/bin/env node
// The npm package's command, the same checker as tools/check.mjs. validate.mjs is made when the package is packed, so that
// installing it needs nothing else.
import { readFileSync } from 'node:fs';
import { checker } from './checker.mjs';
import { checkFiles } from './files.mjs';
import validate from './validate.mjs';

const registry = JSON.parse(readFileSync(new URL('../registry.json', import.meta.url), 'utf8'));
checkFiles(checker(validate, registry), 'npx open-engine-telemetry');
