import { type Db, many, one } from '../db/pool';

export type Posting = { account: string; amountMinor: number; currency: string; userId?: string | null };
export type TxnKind = 'authorization' | 'capture' | 'refund' | 'bonus' | 'fee' | 'reversal' | 'payout' | 'adjustment';

/**
 * Post a balanced, immutable ledger transaction. Idempotent on idempotencyKey: a replay returns the existing txn
 * and posts nothing. Balance is enforced by a deferred constraint trigger in the database as well as here.
 */
export async function post(db: Db, t: { kind: TxnKind; idempotencyKey: string; challengeId?: string | null; memo?: string; isTest: boolean; createdBy?: string | null; reversesId?: string | null; postings: Posting[] }) {
  const sums = new Map<string, number>();
  for (const p of t.postings) {
    if (!Number.isInteger(p.amountMinor) || p.amountMinor === 0) throw new Error('posting amounts must be non-zero integers');
    sums.set(p.currency, (sums.get(p.currency) ?? 0) + p.amountMinor);
  }
  for (const [cur, s] of sums) if (s !== 0) throw new Error(`unbalanced ${cur} txn: ${s}`);
  if (sums.size !== 1) throw new Error('ledger transactions are single-currency');
  const ins = await one<{ id: string }>(db, `insert into ledger_transactions(kind, challenge_id, idempotency_key, memo, reverses_id, is_test, created_by) values ($1,$2,$3,$4,$5,$6,$7)
    on conflict (idempotency_key) do nothing returning id`, [t.kind, t.challengeId ?? null, t.idempotencyKey, t.memo ?? '', t.reversesId ?? null, t.isTest, t.createdBy ?? null]);
  if (!ins) {
    const existing = await one<{ id: string }>(db, 'select id from ledger_transactions where idempotency_key=$1', [t.idempotencyKey]);
    return { id: existing!.id, replay: true };
  }
  for (const p of t.postings) {
    await db.query('insert into ledger_entries(txn_id, account, user_id, amount_minor, currency) values ($1,$2,$3,$4,$5)', [ins.id, p.account, p.userId ?? null, p.amountMinor, p.currency]);
  }
  return { id: ins.id, replay: false };
}

export const acct = {
  clearing: 'provider_clearing', // money held by the (fake) payment provider on our behalf
  pool: (challengeId: string) => `pool:${challengeId}`,
  payable: (userId: string) => `user:${userId}:payable`,
  fees: 'platform:fees',
  adjustments: 'platform:adjustments',
};

export async function balances(db: Db, filter: { challengeId?: string } = {}) {
  return many<any>(db, `select le.account, le.currency, sum(le.amount_minor)::bigint balance, count(*)::int entries from ledger_entries le join ledger_transactions lt on lt.id=le.txn_id
    where ($1::uuid is null or lt.challenge_id=$1) group by le.account, le.currency order by le.account`, [filter.challengeId ?? null]);
}

/** Global integrity check: every transaction balances, and the sum of all entries per currency is zero. */
export async function integrity(db: Db) {
  const unbalanced = await many(db, `select txn_id, currency, sum(amount_minor) s from ledger_entries group by txn_id, currency having sum(amount_minor) <> 0`);
  const total = await many(db, `select currency, sum(amount_minor)::bigint s from ledger_entries group by currency`);
  return { unbalancedTxns: unbalanced.length, totals: total, ok: unbalanced.length === 0 && total.every((t: any) => Number(t.s) === 0) };
}
