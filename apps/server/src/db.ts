import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export type Row = Record<string, any>;
export type Query = <T extends Row = Row>(sql: string, params?: unknown[]) => Promise<T[]>;
export interface Db {
  q: Query;
  tx<T>(fn: (q: Query) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

pg.types.setTypeParser(20, Number); // bigint -> number (Telegram ids fit in 2^53)

const MIGRATIONS = fileURLToPath(new URL('../../../supabase/migrations/', import.meta.url));

/** With DATABASE_URL: PostgreSQL (Supabase). Without it: embedded PGlite for local use and tests. */
export async function createDb(url?: string, dataDir?: string): Promise<Db> {
  let db: Db;
  let exec: (sql: string) => Promise<unknown>;
  if (url) {
    const local = /@(localhost|127\.0\.0\.1)/.test(url);
    const pool = new pg.Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false } });
    exec = (s) => pool.query(s);
    db = {
      q: async (s, p) => (await pool.query(s, p)).rows,
      async tx(fn) {
        const c = await pool.connect();
        try {
          await c.query('begin');
          const out = await fn(async (s, p) => (await c.query(s, p)).rows);
          await c.query('commit');
          return out;
        } catch (e) {
          await c.query('rollback');
          throw e;
        } finally {
          c.release();
        }
      },
      close: () => pool.end(),
    };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const lite = new PGlite(dataDir, { parsers: { 20: Number } });
    exec = (s) => lite.exec(s);
    db = {
      q: async (s, p) => (await lite.query(s, p as any[])).rows as any[],
      tx: (fn) => lite.transaction((t) => fn(async (s, p) => (await t.query(s, p as any[])).rows as any[])) as any,
      close: () => lite.close(),
    };
  }
  for (const f of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    await exec(readFileSync(MIGRATIONS + f, 'utf8'));
  }
  return db;
}
