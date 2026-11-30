import { assertTransition, membershipTransitions, type MembershipStatus } from '@milecrew/core';
import { type Actor, type Db, many, one } from '../db/pool';
import { AppError, notFound } from '../errors';
import { decideForUser } from './markets';
import { track } from './events';

/**
 * Membership (SANDBOX billing channel). Entitlements are separate from contest eligibility and payout formulas:
 * nothing here affects who can enter, win, or receive a payout.
 */
export const PLANS = { crew_plus: { priceMinor: 499, currency: 'USD', periodDays: 30, trialDays: 7, entitlements: ['private_crews', 'full_history'] }, host_pro: { priceMinor: 1999, currency: 'USD', periodDays: 30, trialDays: 0, entitlements: ['host_tools', 'private_crews', 'full_history'] } } as const;
export type Plan = keyof typeof PLANS;
const GRACE_DAYS = 3;

async function transition(db: Db, m: any, to: MembershipStatus, type: string, extra = '') {
  if (m.status !== to) assertTransition('membership', membershipTransitions, m.status, to);
  await db.query(`update memberships set status=$2, updated_at=now() ${extra} where id=$1`, [m.id, to]);
  await db.query(`insert into membership_events(membership_id, type, event_key) values ($1,$2,$3) on conflict do nothing`, [m.id, type, `${m.id}:${type}:${Date.now()}`]);
}

export async function startMembership(db: Db, actor: Actor, plan: Plan, opts: { trial?: boolean } = {}) {
  const d = await decideForUser(db, actor.userId, 'membership');
  if (!d.allowed) throw new AppError('unavailable_in_market', 'Membership isn’t available in your country yet', { reason: d.reason });
  const existing = await one<any>(db, `select * from memberships where user_id=$1 and plan=$2 and status in ('trial','active','grace','cancelled')`, [actor.userId, plan]);
  if (existing) return { membership: existing, restored: true };
  const p = PLANS[plan];
  const trial = opts.trial && p.trialDays > 0;
  const m = await one<any>(db, `insert into memberships(user_id, plan, channel, status, current_period_end, is_test) values ($1,$2,'sandbox',$3, now() + make_interval(days => $4), true) returning *`, [actor.userId, plan, trial ? 'trial' : 'active', trial ? p.trialDays : p.periodDays]);
  await db.query(`insert into membership_events(membership_id, type, event_key) values ($1,$2,$3)`, [m.id, trial ? 'trial_started' : 'purchased', `${m.id}:start`]);
  await track(db, { name: trial ? 'membership_trial' : 'membership_purchase', userId: actor.userId, dedupeKey: `mship:${m.id}:start`, props: { source: 'sandbox' } });
  return { membership: m, restored: false };
}

export async function cancelMembership(db: Db, actor: Actor, id: string) {
  const m = await one<any>(db, 'select * from memberships where id=$1 and user_id=$2', [id, actor.userId]);
  if (!m) throw notFound('Membership');
  await transition(db, m, 'cancelled', 'cancelled', ', auto_renew=false'); // access continues until current_period_end
  await track(db, { name: 'membership_cancel', userId: actor.userId, dedupeKey: `mship:${m.id}:cancel` });
}

export async function refundMembership(db: Db, actorId: string, id: string) {
  const m = await one<any>(db, 'select * from memberships where id=$1', [id]);
  if (!m) throw notFound('Membership');
  await transition(db, m, 'refunded', 'refunded', ', auto_renew=false, current_period_end=now()');
  await track(db, { name: 'membership_refund', userId: m.user_id, dedupeKey: `mship:${m.id}:refund` });
  void actorId;
}

/** Restore = look up the account's existing entitlement (e.g. on a second device). */
export async function restore(db: Db, actor: Actor) {
  return many<any>(db, `select * from memberships where user_id=$1 and status in ('trial','active','grace','cancelled') and current_period_end > now() - make_interval(days => ${GRACE_DAYS})`, [actor.userId]);
}

/** Renewal job: renew auto-renewing; move lapsed to grace, then expire. `failUserIds` simulates card failures. */
export async function renewalTick(db: Db, opts: { now?: Date; failUserIds?: string[] } = {}) {
  const now = opts.now ?? new Date();
  const due = await many<any>(db, `select * from memberships where status in ('trial','active','grace','cancelled') and current_period_end <= $1`, [now]);
  for (const m of due) {
    const p = PLANS[m.plan as Plan];
    if (m.status === 'cancelled') await transition(db, m, 'expired', 'expired');
    else if (m.status === 'grace') {
      if (now.getTime() - m.current_period_end.getTime() > GRACE_DAYS * 86_400_000) await transition(db, m, 'expired', 'expired');
    } else if (m.auto_renew && !opts.failUserIds?.includes(m.user_id)) {
      await transition(db, { ...m, status: m.status }, 'active', 'renewed', `, current_period_end = current_period_end + make_interval(days => ${p.periodDays})`);
      await track(db, { name: 'membership_renewal', userId: m.user_id, dedupeKey: `mship:${m.id}:renew:${m.current_period_end.toISOString()}` });
    } else await transition(db, m, m.status === 'trial' ? 'expired' : 'grace', 'payment_failed');
  }
  return { processed: due.length };
}

export async function hasEntitlement(db: Db, userId: string, ent: string) {
  const ms = await many<any>(db, `select plan from memberships where user_id=$1 and status in ('trial','active','grace','cancelled') and current_period_end > now() - make_interval(days => ${GRACE_DAYS})`, [userId]);
  return ms.some((m) => (PLANS[m.plan as Plan].entitlements as readonly string[]).includes(ent));
}
