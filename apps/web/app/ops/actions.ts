'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, tx, activities, challenges, finalize, ops, markets, tick, type Role } from '@milecrew/server';
import { CAPABILITIES } from '@milecrew/core';
import { getActor } from '@/lib/session';

const s = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
async function need(...roles: Role[]) { return auth.requireRole(await getActor(), ...roles); }
function done(path: string, msg?: string) { revalidatePath(path); if (msg) redirect(`${path}?msg=${encodeURIComponent(msg)}`); }

export async function decideActivityAction(f: FormData) {
  const a = await need('reviewer');
  await tx(a, (db) => activities.decideActivity(db, a, s(f, 'id'), s(f, 'decision') as 'accept' | 'reject', s(f, 'reason') || 'other', s(f, 'note') || undefined));
  done('/ops/review', 'Decision saved');
}
export async function resolveAppealAction(f: FormData) {
  const a = await need('reviewer');
  await tx(a, (db) => activities.resolveAppeal(db, a, s(f, 'id'), s(f, 'outcome') as 'upheld' | 'denied', s(f, 'note') || 'reviewed'));
  done('/ops/review', 'Appeal resolved');
}
export async function createChallengeAction(f: FormData) {
  const a = await need('admin', 'host');
  const goals = s(f, 'goals').split(',').map((x) => Math.round(Number(x.trim()) * (s(f, 'goalUnit') === 'mi' ? 1609.344 : 1000))).filter((n) => n > 0);
  const mode = s(f, 'mode') || 'free';
  const r = await tx('service', (db) => challenges.createDraft(db, a, {
    title: s(f, 'title'), brief: s(f, 'brief'), hostId: s(f, 'hostId'), mode, visibility: s(f, 'visibility') || 'public', timeZone: s(f, 'timeZone'),
    startLocal: s(f, 'startLocal'), endLocal: s(f, 'endLocal'), goalOptionsM: goals, lateEntry: f.get('lateEntry') === 'on',
    graceMinutes: Number(s(f, 'graceHours') || 24) * 60, acceptedSources: mode === 'free' || mode === 'cause' ? ['gps_app', 'manual'] : ['gps_app'], isTest: mode === 'paid',
  }, mode === 'paid' ? { pool: { currency: s(f, 'currency') || 'USD', entryMinor: Math.round(Number(s(f, 'entry') || 10) * 100), feeBps: Math.round(Number(s(f, 'feePct') || 15) * 100) } } : {}));
  redirect(`${s(f, 'back') || '/ops/challenges'}/${r.challenge.id}`);
}
export async function publishAction(f: FormData) {
  const a = await need('admin', 'host');
  await tx('service', (db) => challenges.publish(db, a, s(f, 'id'), s(f, 'reason') || 'publish'));
  done(`${s(f, 'back')}/${s(f, 'id')}`, 'Published');
}
export async function cancelAction(f: FormData) {
  const a = await need('admin');
  const reason = s(f, 'reason');
  await tx('service', (db) => ops.cancelChallenge(db, a, s(f, 'id'), reason));
  done(`/ops/challenges/${s(f, 'id')}`, 'Cancelled and refunded');
}
export async function finalizeAction(f: FormData) {
  const a = await need('admin');
  const r: any = await tx('service', (db) => finalize.finalizeChallenge(db, s(f, 'id'), { actor: a, force: f.get('force') === 'on' }));
  done(`/ops/challenges/${s(f, 'id')}`, r.blocked ? `Not yet: ${r.blocked}${r.count ? ` (${r.count})` : ''} until ${r.until}` : r.alreadyFinalized ? 'Already finalized — nothing changed' : 'Finalized');
}
export async function cloneAction(f: FormData) {
  const a = await need('admin', 'host');
  const r = await tx('service', (db) => challenges.cloneNextWeek(db, a, s(f, 'id')));
  redirect(`${s(f, 'back') || '/ops/challenges'}/${r.challenge.id}`);
}
export async function inviteAction(f: FormData) {
  const a = await need('admin', 'host');
  await tx('service', (db) => challenges.createInvite(db, a, s(f, 'id'), { maxUses: s(f, 'maxUses') ? Number(s(f, 'maxUses')) : null }));
  done(`${s(f, 'back')}/${s(f, 'id')}`, 'Invite created');
}
export async function revokeInviteAction(f: FormData) {
  const a = await need('admin', 'host');
  await tx('service', (db) => challenges.revokeInvite(db, a, s(f, 'code'), s(f, 'reason') || 'revoked by host'));
  done(`${s(f, 'back')}/${s(f, 'id')}`, 'Invite revoked');
}
export async function trackingLinkAction(f: FormData) {
  const a = await need('admin', 'host');
  await tx('service', (db) => ops.createTrackingLink(db, a, s(f, 'hostId'), s(f, 'challengeId') || null, s(f, 'channel'), s(f, 'label')));
  done(s(f, 'back') || '/host', 'Link created');
}
export async function adjustmentAction(f: FormData) {
  const a = await need('finance');
  await tx('service', (db) => finalize.decideAdjustment(db, a, s(f, 'id'), s(f, 'decision') as 'approve' | 'reject', s(f, 'reason')));
  done('/ops/finance', 'Adjustment decided');
}
export async function payoutsAction() {
  await need('finance');
  await tx('service', (db) => finalize.processPayouts(db));
  done('/ops/finance', 'Payouts processed (sandbox)');
}
export async function marketAction(f: FormData) {
  const a = await need('admin');
  const code = s(f, 'market');
  const cur = await tx('service', (db) => markets.currentPolicy(db, code));
  const caps: any = { ...(cur?.capabilities ?? {}) };
  for (const c of CAPABILITIES) {
    const on = f.get(`cap_${c}`) === 'on';
    caps[c] = { ...(caps[c] ?? {}), enabled: on, environment: c === 'free_participation' ? undefined : 'sandbox' };
  }
  await tx('service', (db) => markets.publishPolicy(db, a.userId, code, caps, s(f, 'reason')));
  done('/ops/markets', `Published ${code} policy`);
}
export async function fulfillmentAction(f: FormData) {
  const a = await need('admin');
  await tx('service', (db) => ops.setFulfillment(db, a, s(f, 'id'), s(f, 'status') as any, s(f, 'reason')));
  done('/ops/rewards', 'Fulfillment updated');
}
export async function causeAction(f: FormData) {
  const a = await need('finance');
  await tx('service', (db) => ops.recordCauseEntry(db, a, s(f, 'id'), s(f, 'kind') as any, Math.round(Number(s(f, 'amount')) * 100), s(f, 'note'), s(f, 'receipt') || null));
  done('/ops/rewards', 'Recorded');
}
export async function supportAction(f: FormData) {
  const a = await need('support');
  await tx('service', (db) => ops.resolveSupportCase(db, a, s(f, 'id'), s(f, 'resolution')));
  done('/ops/support', 'Resolved');
}
export async function moderateAction(f: FormData) {
  const a = await need('support');
  await tx('service', (db) => ops.moderateProfile(db, a, s(f, 'userId'), s(f, 'status') as any, s(f, 'reason')));
  done('/ops/support', 'Profile updated');
}
export async function approveCampaignAction(f: FormData) {
  const a = await need('admin');
  await tx('service', (db) => ops.approveCampaign(db, a, s(f, 'id'), s(f, 'reason')));
  done('/ops/rewards', 'Campaign approved');
}
export async function runJobsAction() {
  await need('admin');
  await tick();
  done('/ops/jobs', 'Tick complete');
}
