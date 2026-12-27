// Writes the schema's validator as one file, for the npm package. `npm pack` and `npm publish` run it.
import { writeFileSync } from 'node:fs';
import { browserValidator } from './schema.mjs';

writeFileSync(new URL('validate.mjs', import.meta.url), browserValidator());
