import pg from 'pg';
export default async function () {
  const url = process.env.TEST_DATABASE_URL ?? 'postgres://milecrew:milecrew@localhost:5432/milecrew_test';
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  await c.end();
}
