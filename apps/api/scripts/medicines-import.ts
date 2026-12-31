// pnpm medicines:import [--file path] [--apply]
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadDatabaseEnv, requireLocalUrl, withClient } from './database-setup.ts';
import { importMedicines } from './medicine-list.ts';

const { values } = parseArgs({
  options: {
    file: {
      type: 'string',
      default: resolve(import.meta.dirname, '../../../data/medicines/dgda-registered-drugs.json'),
    },
    apply: { type: 'boolean', default: false },
  },
});
loadDatabaseEnv();
// This machine only, until reuse of the data is permitted. See docs/architecture/medicine-catalogue.md.
const report = await withClient(requireLocalUrl('DATABASE_MIGRATION_URL').href, (client) =>
  importMedicines(client, readFileSync(values.file), { apply: values.apply }),
);
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(values.apply ? 'Imported.\n' : 'Nothing was saved. Add --apply to import.\n');
