import { auth, tx, one, AppError } from '@milecrew/server';
import { profileUpdateSchema, isValidTimeZone, supportedLanguage } from '@milecrew/core';
import { handler, jsonBody } from '@/lib/api';
import { getActor } from '@/lib/session';

export const GET = handler(async () => {
  const actor = auth.requireActor(await getActor());
  return tx(actor, async (db) => ({
    userId: actor.userId, roles: actor.roles, hostIds: actor.hostIds,
    profile: await one(db, 'select display_name "displayName", locale, units, time_zone "timeZone", residence_country "residenceCountry", payout_country "payoutCountry" from profiles where user_id=$1', [actor.userId]),
    notifications: await one(db, 'select reminders, marketing, quiet_start_hour "quietStartHour", quiet_end_hour "quietEndHour" from notification_preferences where user_id=$1', [actor.userId]),
    email: (await one<any>(db, 'select email from users where id=$1', [actor.userId]))?.email,
  }));
});

/** Preferences are independent: language, units, time zone, residence. Changing time zone never moves a deadline. */
export const PATCH = handler(async (req) => {
  const actor = auth.requireActor(await getActor());
  const p = profileUpdateSchema.parse(await jsonBody(req, 10_000));
  if (p.timeZone && !isValidTimeZone(p.timeZone)) throw new AppError('invalid', 'Unknown time zone');
  return tx(actor, async (db) => {
    const sets: string[] = []; const vals: unknown[] = [actor.userId];
    const add = (col: string, v: unknown) => { vals.push(v); sets.push(`${col}=$${vals.length}`); };
    if (p.displayName !== undefined) add('display_name', p.displayName);
    if (p.locale !== undefined) add('locale', p.locale);
    if (p.units !== undefined) add('units', p.units);
    if (p.timeZone !== undefined) add('time_zone', p.timeZone);
    if (p.residenceCountry !== undefined) add('residence_country', p.residenceCountry);
    if (sets.length) await db.query(`update profiles set ${sets.join(', ')}, updated_at=now() where user_id=$1`, vals);
    if (p.notifications) {
      const n = p.notifications;
      await db.query(`update notification_preferences set reminders=coalesce($2,reminders), marketing=coalesce($3,marketing), quiet_start_hour=coalesce($4,quiet_start_hour), quiet_end_hour=coalesce($5,quiet_end_hour) where user_id=$1`, [actor.userId, n.reminders ?? null, n.marketing ?? null, n.quietStartHour ?? null, n.quietEndHour ?? null]);
      if (n.marketing !== undefined) await db.query(`insert into consent_records(user_id, kind, version, granted, source) values ($1,'marketing_email','2026-11',$2,'profile')`, [actor.userId, n.marketing]);
    }
    return { ok: true, language: supportedLanguage(p.locale) };
  });
});
