import { redirect, notFound } from 'next/navigation';
import { formatMoney } from '@milecrew/core';
import { tx, one } from '@milecrew/server';
import { getActor, viewerPrefs } from '@/lib/session';
import { StartCheckout } from './StartCheckout';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false }, title: 'Entry checkout (sandbox)' };

/** Separates "pay entry" from "participate": the enrollment exists, payment status is tracked on its own. */
export default async function Checkout({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getActor();
  if (!actor) redirect('/signin');
  const prefs = await viewerPrefs(actor);
  const e = await tx('service', (db) => one<any>(db, `select e.id, e.status, c.title, c.slug, p.currency, p.entry_minor, p.fee_bps, pi.status pay_status from enrollments e join challenges c on c.id=e.challenge_id join paid_pools p on p.challenge_id=c.id left join payment_intents pi on pi.enrollment_id=e.id where e.id=$1 and e.user_id=$2`, [id, actor.userId]));
  if (!e) notFound();
  if (e.status === 'active') redirect(`/c/${e.slug}`);
  return (
    <>
      <div className="test-banner">Sandbox · test money only · no real card is charged</div>
      <div className="wrap stack" style={{ paddingTop: 28, maxWidth: 560 }}>
        <span className="eyebrow">{e.title}</span>
        <h1 style={{ fontSize: 44 }}>Entry: {formatMoney(e.entry_minor, e.currency, prefs.locale, { showCode: true })}</h1>
        <p className="muted">Your entry is held in the pool until results are final. We confirm payment only when the provider tells us it succeeded — not when you’re redirected back.</p>
        {e.pay_status && e.pay_status !== 'created' && <div className="notice warn">Last attempt: {e.pay_status}. You can try again.</div>}
        <StartCheckout enrollmentId={e.id} />
      </div>
    </>
  );
}
