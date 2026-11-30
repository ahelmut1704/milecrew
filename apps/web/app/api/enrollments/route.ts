import { auth, tx, enrollments } from '@milecrew/server';
import { handler, jsonBody } from '@/lib/api';
import { getActor, anonId } from '@/lib/session';
/** Join. All eligibility (market, invite, rules version, overlap) is enforced server-side. */
export const POST = handler(async (req) => {
  const actor = auth.requireActor(await getActor());
  const body = await jsonBody(req, 10_000);
  const anon = body.anonId ?? (await anonId());
  const r = await tx(actor, (db) => enrollments.join(db, actor, body, { anonId: anon }));
  return { enrollmentId: r.enrollment.id, status: r.enrollment.status, created: r.created, needsPayment: r.enrollment.status === 'registered' };
});
