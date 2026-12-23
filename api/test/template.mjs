// Builds the empty test database once per schema version; every test file then starts from its own copy.
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { SCHEMA } from '../dist/schema.js';
const dir = new URL('../node_modules/.cache/', import.meta.url);
export const file = new URL(`agroconnect-${createHash('sha256').update(SCHEMA).digest('hex').slice(0, 12)}.tar`, dir);
if (!existsSync(file)) {
  const { PGlite } = await import('@electric-sql/pglite');
  const { postgis } = await import('@electric-sql/pglite-postgis');
  const db = await PGlite.create({ extensions: { postgis } });
  await db.exec(SCHEMA);
  mkdirSync(dir, { recursive: true });
  const part = new URL(`${file.href}.${process.pid}`);
  writeFileSync(part, Buffer.from(await (await db.dumpDataDir('none')).arrayBuffer()));
  renameSync(part, file);
  await db.close();
}
