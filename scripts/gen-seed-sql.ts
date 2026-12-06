// Regenerates the reference-data migration from src/config/*.json.
// Usage: npm run gen:seed
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildReferenceSql, REFERENCE_MIGRATION } from './reference-sql';

const out = resolve(process.cwd(), REFERENCE_MIGRATION);
writeFileSync(out, buildReferenceSql(), 'utf8');
console.log(`Wrote ${REFERENCE_MIGRATION}`);
