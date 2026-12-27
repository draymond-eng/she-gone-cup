// Run before every push: refreshes the offline cache version in sw.js and the seed in schema.sql.
// `npm test` fails if this was forgotten.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { seedEdition } from '../js/seed.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const walk = (p) => (statSync(root + p).isDirectory() ? readdirSync(root + p).sort().flatMap((f) => walk(`${p}/${f}`)) : [p]);
const files = ['index.html', 'style.css', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', ...walk('assets'), ...walk('fonts').filter((f) => f.endsWith('.woff2')), ...walk('js')];
const hash = createHash('sha256');
for (const f of files) hash.update(f).update(readFileSync(root + f));
const version = hash.digest('hex').slice(0, 12);

const outputs = {
  'sw.js': (s) => s.replace(/const VERSION = .*;/, `const VERSION = '${version}';`).replace(/const FILES = .*;/, `const FILES = ${JSON.stringify(files)};`),
  'supabase/schema.sql': (s) => s.replace(/\$seed\$[\s\S]*?\$seed\$/, () => `$seed$${JSON.stringify(seedEdition)}$seed$`),
};
let stale = false;
for (const [file, fn] of Object.entries(outputs)) {
  const was = readFileSync(root + file, 'utf8'), now = fn(was);
  if (was === now) continue;
  stale = true;
  if (process.argv.includes('--check')) console.error(`${file} is out of date. Run: npm run stamp`);
  else { writeFileSync(root + file, now); console.log(`updated ${file}`); }
}
if (stale && process.argv.includes('--check')) process.exit(1);
