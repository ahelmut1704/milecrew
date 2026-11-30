import { type Actor, type Db, many, one } from '../db/pool';
import { audit, sha256 } from './util';

/** Account data export (JSON). Includes the runner's own raw traces; never other people's data. */
export async function exportData(db: Db, actor: Actor) {
  const uid = actor.userId;
  return {
    exportedAt: new Date().toISOString(),
    account: await one(db, 'select id, email, created_at from users where id=$1', [uid]),
    profile: await one(db, 'select display_name, locale, units, time_zone, residence_country, payout_country from profiles where user_id=$1', [uid]),
    notificationPreferences: await one(db, 'select reminders, marketing, quiet_start_hour, quiet_end_hour from notification_preferences where user_id=$1', [uid]),
    consents: await many(db, 'select kind, version, granted, source, created_at from consent_records where user_id=$1 order by created_at', [uid]),
    enrollments: await many(db, `select c.title, c.slug, e.goal_m, e.status, e.joined_at, rv.version rule_version from enrollments e join challenges c on c.id=e.challenge_id join rule_versions rv on rv.id=e.rule_version_id where e.user_id=$1`, [uid]),
    activities: await many(db, `select a.id, a.source, a.started_at, a.ended_at, a.reported_distance_m, a.moving_s, a.elapsed_s, a.status, a.status_reason, t.points as trace from activities a left join activity_traces t on t.activity_id=a.id where a.user_id=$1`, [uid]),
    appeals: await many(db, 'select activity_id, message, status, resolution_note, created_at from appeals where user_id=$1', [uid]),
    payments: await many(db, `select p.amount_minor, p.currency, p.status, p.is_test, p.created_at from payment_intents p join enrollments e on e.id=p.enrollment_id where e.user_id=$1`, [uid]),
    ledger: await many(db, `select lt.kind, le.amount_minor, le.currency, lt.is_test, lt.created_at from ledger_entries le join ledger_transactions lt on lt.id=le.txn_id where le.user_id=$1`, [uid]),
    memberships: await many(db, 'select plan, status, current_period_end, channel from memberships where user_id=$1', [uid]),
  };
}

/**
 * Delete an account. Removes profile, sessions, activities, traces, evidence, appeals, consents and preferences.
 * Kept (documented in docs/privacy.md): enrollments and ledger/settlement/payout rows needed for settlement and audit,
 * linked only to the pseudonymous user id; the email is replaced by a salted hash used solely to prevent
 * settlement fraud via re-registration. Product events lose their user link.
 */
export async function deleteAccount(db: Db, actor: Actor, reason = 'user requested deletion') {
  const uid = actor.userId;
  const u = await one<any>(db, 'select email from users where id=$1', [uid]);
  await db.query('delete from activities where user_id=$1', [uid]); // cascades traces, evidence, credits, appeals, decisions
  await db.query('delete from sessions where user_id=$1', [uid]);
  await db.query('delete from consent_records where user_id=$1', [uid]);
  await db.query('delete from notification_preferences where user_id=$1', [uid]);
  await db.query('delete from crew_memberships where user_id=$1', [uid]);
  await db.query(`update profiles set display_name='Deleted runner', residence_country=null, payout_country=null, moderation_status='hidden' where user_id=$1`, [uid]);
  await db.query(`update users set email=null, email_hash=$2, deleted_at=now() where id=$1`, [uid, u?.email ? sha256(`deleted:${u.email}`) : null]);
  await db.query(`update enrollments set status='cancelled', status_reason='account_deleted' where user_id=$1 and status in ('registered','active')`, [uid]);
  await db.query(`update product_events set user_id=null where user_id=$1`, [uid]);
  await db.query(`update attribution_touches set user_id=null where user_id=$1`, [uid]);
  await db.query(`delete from message_deliveries where user_id=$1 and status in ('queued','suppressed')`, [uid]);
  await audit(db, { actorId: null, actorRole: 'runner', action: 'account.delete', entityType: 'user', entityId: uid, reason });
  return { deleted: true };
}
