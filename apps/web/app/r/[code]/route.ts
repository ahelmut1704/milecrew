import { NextResponse } from 'next/server';
import { tx, ops, one } from '@milecrew/server';
import { ANON_COOKIE, newAnonId, anonId, getActor } from '@/lib/session';

/**
 * Creator / campaign tracking link: /r/<code>. Records a first-party landing touch (30-day scope), then sends the
 * visitor to the challenge (or host page). No third-party trackers.
 */
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const anon = (await anonId()) ?? newAnonId();
  const actor = await getActor().catch(() => null);
  const dest = await tx('service', async (db) => {
    const link = await ops.recordTouch(db, anon, code, new URL(req.url).pathname, actor?.userId);
    if (!link) return '/challenges';
    if (link.challenge_id) {
      const c = await one<any>(db, 'select slug, status from challenges where id=$1', [link.challenge_id]);
      if (c && ['published', 'active'].includes(c.status)) return `/c/${c.slug}?ref=${code}`;
    }
    // link without a challenge (or an ended one): the host's current public challenge
    const cur = await one<any>(db, `select c.slug from tracking_links t join challenges c on c.host_id=t.host_id where t.code=$1 and c.visibility='public' and c.status in ('published','active') and c.enroll_until > now() order by c.start_at limit 1`, [code]);
    return cur ? `/c/${cur.slug}?ref=${code}` : '/challenges';
  });
  const res = NextResponse.redirect(new URL(dest, req.url), 302);
  res.cookies.set(ANON_COOKIE, anon, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 30 * 86400 });
  res.cookies.set('mc_ref', code, { httpOnly: false, sameSite: 'lax', path: '/', maxAge: 30 * 86400 });
  return res;
}
