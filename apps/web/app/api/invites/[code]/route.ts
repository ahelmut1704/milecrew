import { tx, challenges } from '@milecrew/server';
import { handler } from '@/lib/api';
/** Resolve an invite for the app. Reveals only what the invite covers: the challenge slug, or why it can't be used. */
export const GET = handler(async (_req, { params }) => {
  const { code } = await params;
  const r = await tx('service', (db) => challenges.checkInvite(db, code));
  return r.ok ? { ok: true, slug: r.invite.slug } : { ok: false, reason: r.reason };
});
