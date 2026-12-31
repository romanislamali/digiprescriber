// pnpm medicines:review --hide <code> [--hide <code>...]
// pnpm medicines:review --reviewed-by "Name, qualification"
import { parseArgs } from 'node:util';
import { loadDatabaseEnv, requireLocalUrl, withClient } from './database-setup.ts';
import { hideReviewed, markReviewed } from './medicine-list.ts';

const { values } = parseArgs({
  options: {
    hide: { type: 'string', multiple: true, default: [] },
    'reviewed-by': { type: 'string' },
  },
});
const { hide, 'reviewed-by': reviewer } = values;
if (hide.length === 0 && reviewer === undefined) {
  throw new Error('Use --hide <code> or --reviewed-by "Name, qualification"');
}
loadDatabaseEnv();
await withClient(requireLocalUrl('DATABASE_MIGRATION_URL').href, async (client) => {
  if (hide.length > 0) await hideReviewed(client, hide);
  if (reviewer !== undefined) await markReviewed(client, reviewer);
});
process.stdout.write('Saved.\n');
