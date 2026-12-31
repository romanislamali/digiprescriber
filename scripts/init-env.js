// Creates .env and .env.database from the examples, with random local passwords.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const files = ['.env', '.env.database'];

const existing = files.filter((file) => existsSync(resolve(root, file)));
if (existing.length > 0) {
  process.stderr.write(`Nothing changed: ${existing.join(' and ')} already exists.\n`);
  process.exit(1);
}

const passwords = new Map();
for (const file of files) {
  const content = readFileSync(resolve(root, `${file}.example`), 'utf8').replace(
    /change-me-\w+/g,
    (placeholder) => {
      if (!passwords.has(placeholder)) passwords.set(placeholder, randomBytes(24).toString('hex'));
      return passwords.get(placeholder);
    },
  );
  writeFileSync(resolve(root, file), content, { mode: 0o600, flag: 'wx' });
}
process.stdout.write(`Created ${files.join(' and ')}.\n`);
