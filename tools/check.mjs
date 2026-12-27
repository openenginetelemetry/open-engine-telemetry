// node tools/check.mjs FILE...   Checks logs (.oet, .oet.gz) and device descriptions (.json) against Open Engine Telemetry 0.3.
import { checkFiles } from './files.mjs';
import { checkLine, checkLog } from './schema.mjs';

checkFiles({ checkLine, checkLog }, 'node tools/check.mjs');
