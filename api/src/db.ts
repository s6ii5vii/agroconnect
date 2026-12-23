import { readFile } from 'node:fs/promises';
import { SCHEMA } from './schema.js';

export interface Sql {
  query<T = any>(text: string, params?: unknown[]): Promise<T[]>;
}
/** The one place that knows which database we run on. */
export abstract class Db implements Sql {
  abstract query<T = any>(text: string, params?: unknown[]): Promise<T[]>;
  abstract tx<T>(work: (sql: Sql) => Promise<T>): Promise<T>;
  abstract close(): Promise<void>;
}

async function realPostgres(url: string): Promise<Db> {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url });
  await pool.query(SCHEMA);
  return new (class extends Db {
    async query(text: string, params?: unknown[]) { return (await pool.query(text, params as any[])).rows as any; }
    async tx<T>(work: (sql: Sql) => Promise<T>) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const out = await work({ query: async (t, p) => (await c.query(t, p as any[])).rows as any });
        await c.query('COMMIT');
        return out;
      } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    }
    async close() { await pool.end(); }
  })();
}

/** Postgres + PostGIS running inside Node, so the demo needs no database install. */
async function embedded(dir?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  const { postgis } = await import('@electric-sql/pglite-postgis');
  // Tests load a ready-made empty database (test/template.mjs) instead of installing PostGIS each time.
  const template = !dir && process.env.PGLITE_TEMPLATE;
  const loadDataDir = template ? new Blob([await readFile(template)]) : undefined;
  const lite = await PGlite.create({ dataDir: dir, loadDataDir, extensions: { postgis } });
  if (!template) await lite.exec(SCHEMA);
  return new (class extends Db {
    async query(text: string, params?: unknown[]) { return (await lite.query(text, params as any[])).rows as any; }
    tx<T>(work: (sql: Sql) => Promise<T>) {
      return lite.transaction((t) =>
        work({ query: async (q, p) => (await t.query(q, p as any[])).rows as any })) as Promise<T>;
    }
    async close() { await lite.close(); }
  })();
}

export const openDb = () => process.env.DATABASE_URL
  ? realPostgres(process.env.DATABASE_URL)
  : embedded(process.env.PGLITE_DIR === 'memory' ? undefined : process.env.PGLITE_DIR ?? './data');
