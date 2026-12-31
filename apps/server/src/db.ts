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
const MIGRATION_TABLE = 'public.nexus_schema_migrations';

async function migratePostgres(pool: pg.Pool) {
  const client = await pool.connect();
  let inTransaction = false;
  try {
    await client.query('begin');
    inTransaction = true;
    await client.query('select pg_advisory_xact_lock(1380270930, 1)');
    await client.query(`create table if not exists ${MIGRATION_TABLE} (
      name text primary key,
      applied_at timestamptz not null default now()
    )`);
    const profiles = (await client.query("select to_regclass('public.profiles') as profiles")).rows[0]?.profiles;
    const appliedRows = (await client.query(`select name from ${MIGRATION_TABLE}`)).rows as { name: string }[];
    const applied = new Set(appliedRows.map((r) => r.name));
    const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
    const unknown = [...applied].filter((name) => !files.includes(name));
    if (unknown.length) throw new Error(`Database has migrations missing from this build: ${unknown.join(', ')}`);
    if (profiles && applied.size === 0) {
      throw new Error(
        'Existing database has no migration history. Verify it matches 0001_init.sql, then baseline it as documented in docs/DEPLOYMENT.md.',
      );
    }
    const firstPending = files.findIndex((name) => !applied.has(name));
    if (firstPending >= 0 && files.slice(firstPending).some((name) => applied.has(name))) {
      throw new Error('Database migration history is out of order; reconcile it before starting the server.');
    }
    for (const name of files) {
      if (applied.has(name)) continue;
      await client.query(readFileSync(`${MIGRATIONS}${name}`, 'utf8'));
      await client.query(`insert into ${MIGRATION_TABLE}(name) values($1)`, [name]);
    }
    await client.query('commit');
    inTransaction = false;
  } catch (error) {
    if (inTransaction) await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

async function migratePglite(lite: import('@electric-sql/pglite').PGlite) {
  await lite.exec('begin');
  let inTransaction = true;
  try {
    await lite.exec(`create table if not exists ${MIGRATION_TABLE} (
      name text primary key,
      applied_at timestamptz not null default now()
    )`);
    const profiles = ((await lite.query("select to_regclass('public.profiles') as profiles")).rows as { profiles: string | null }[])[0]?.profiles;
    const appliedRows = (await lite.query(`select name from ${MIGRATION_TABLE}`)).rows as { name: string }[];
    const applied = new Set(appliedRows.map((r) => r.name));
    const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
    const unknown = [...applied].filter((name) => !files.includes(name));
    if (unknown.length) throw new Error(`Database has migrations missing from this build: ${unknown.join(', ')}`);
    if (profiles && applied.size === 0) {
      throw new Error(
        'Existing database has no migration history. Verify it matches 0001_init.sql, then baseline it as documented in docs/DEPLOYMENT.md.',
      );
    }
    const firstPending = files.findIndex((name) => !applied.has(name));
    if (firstPending >= 0 && files.slice(firstPending).some((name) => applied.has(name))) {
      throw new Error('Database migration history is out of order; reconcile it before starting the server.');
    }
    for (const name of files) {
      if (applied.has(name)) continue;
      await lite.exec(readFileSync(`${MIGRATIONS}${name}`, 'utf8'));
      await lite.query(`insert into ${MIGRATION_TABLE}(name) values($1)`, [name]);
    }
    await lite.exec('commit');
    inTransaction = false;
  } catch (error) {
    if (inTransaction) await lite.exec('rollback');
    throw error;
  }
}

/** With DATABASE_URL: PostgreSQL (Supabase). Without it: embedded PGlite for local use and tests. */
export async function createDb(url?: string, dataDir?: string, ca?: string, production = false): Promise<Db> {
  let db: Db;
  if (url) {
    const parsedUrl = new URL(url);
    const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsedUrl.hostname);
    const poolUrl = new URL(url);
    for (const option of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) poolUrl.searchParams.delete(option);
    const pool = new pg.Pool({
      connectionString: poolUrl.toString(),
      ssl: local && !production ? false : { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
    });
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
    try {
      await migratePostgres(pool);
    } catch (error) {
      await db.close();
      throw error;
    }
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const lite = new PGlite(dataDir, { parsers: { 20: Number } });
    db = {
      q: async (s, p) => (await lite.query(s, p as any[])).rows as any[],
      tx: (fn) => lite.transaction((t) => fn(async (s, p) => (await t.query(s, p as any[])).rows as any[])) as any,
      close: () => lite.close(),
    };
    try {
      await migratePglite(lite);
    } catch (error) {
      await db.close();
      throw error;
    }
  }
  return db;
}
