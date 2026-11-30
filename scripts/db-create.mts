/** Create (or with --drop, recreate) the dev and test databases. Uses ADMIN_DATABASE_URL (a role allowed to create DBs). */
import pg from 'pg';

const admin = process.env.ADMIN_DATABASE_URL ?? 'postgres://milecrew:milecrew@localhost:5432/postgres';
const names = [new URL(process.env.DATABASE_URL ?? 'postgres://milecrew:milecrew@localhost:5432/milecrew').pathname.slice(1), new URL(process.env.TEST_DATABASE_URL ?? 'postgres://milecrew:milecrew@localhost:5432/milecrew_test').pathname.slice(1)];
const drop = process.argv.includes('--drop');

const c = new pg.Client({ connectionString: admin });
await c.connect();
for (const n of drop ? names.slice(0, 1) : names) {
  if (!/^[a-z0-9_]+$/.test(n)) throw new Error(`bad db name ${n}`);
  if (drop) {
    await c.query(`select pg_terminate_backend(pid) from pg_stat_activity where datname=$1 and pid <> pg_backend_pid()`, [n]);
    await c.query(`drop database if exists ${n}`);
  }
  const exists = (await c.query('select 1 from pg_database where datname=$1', [n])).rowCount;
  if (!exists) { await c.query(`create database ${n}`); console.log(`created ${n}`); } else console.log(`${n} exists`);
}
await c.end();
