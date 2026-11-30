import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { env } from '../env';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../db/migrations');

export async function migrate(databaseUrl = env.databaseUrl, log = console.log) {
  const c = new pg.Client({ connectionString: databaseUrl });
  await c.connect();
  try {
    await c.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
    await c.query('select pg_advisory_lock(424242)');
    const done = new Set((await c.query('select name from schema_migrations')).rows.map((r) => r.name));
    for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
      if (done.has(f)) continue;
      const sql = fs.readFileSync(path.join(dir, f), 'utf8');
      await c.query('begin');
      try {
        await c.query(sql);
        await c.query('insert into schema_migrations(name) values ($1)', [f]);
        await c.query('commit');
        log(`applied ${f}`);
      } catch (e) {
        await c.query('rollback');
        throw new Error(`migration ${f} failed: ${(e as Error).message}`);
      }
    }
  } finally {
    await c.query('select pg_advisory_unlock(424242)').catch(() => {});
    await c.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  migrate().then(() => console.log('migrations up to date'), (e) => { console.error(e); process.exit(1); });
}
