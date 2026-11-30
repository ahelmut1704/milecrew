import pg from 'pg';
import { env } from '../env';

// Return int8/numeric as JS numbers (amounts are well within 2^53) and timestamps as Date.
pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1700, (v) => Number(v));

let _pool: pg.Pool | null = null;
export function pool(): pg.Pool {
  if (!_pool) {
    _pool = new pg.Pool({ connectionString: env.databaseUrl, max: Number(process.env.DB_POOL_MAX ?? 10) });
    // An idle client can be dropped by the server (restart, failover, admin termination). Log and let the pool replace it.
    _pool.on('error', (e) => console.error('[db] idle client error:', e.message));
  }
  return _pool;
}
export async function closePool() {
  if (_pool) await _pool.end();
  _pool = null;
}

export type Db = pg.PoolClient;
export type Role = 'admin' | 'reviewer' | 'support' | 'finance' | 'host';
export type Actor = { userId: string; roles: Role[]; hostIds: string[]; isStaff: boolean };
export type TxAs = Actor | null | 'service';

/**
 * Run fn in a transaction under a database role:
 *  - 'service' → mc_service (jobs and privileged server operations, after server-side authorization)
 *  - Actor/null → mc_app with app.user_id / app.roles set, so row-level security applies.
 */
export async function tx<T>(as: TxAs, fn: (db: Db) => Promise<T>, opts: { isolation?: 'serializable' } = {}): Promise<T> {
  const c = await pool().connect();
  try {
    await c.query(opts.isolation === 'serializable' ? 'begin isolation level serializable' : 'begin');
    if (as === 'service') await c.query('set local role mc_service');
    else {
      await c.query('set local role mc_app');
      await c.query("select set_config('app.user_id', $1, true), set_config('app.roles', $2, true)", [as?.userId ?? '', as?.roles.join(',') ?? '']);
    }
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export async function one<T = any>(db: Db, sql: string, params: unknown[] = []): Promise<T | null> {
  const r = await db.query(sql, params);
  return (r.rows[0] as T) ?? null;
}
export async function many<T = any>(db: Db, sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query(sql, params)).rows as T[];
}
