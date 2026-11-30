import { notFound } from 'next/navigation';
import { formatMoney } from '@milecrew/core';
import { tx, payments } from '@milecrew/server';
import { FakePayButtons } from './FakePayButtons';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false }, title: 'FakePay sandbox checkout' };

/** Stand-in for a provider-hosted checkout page. Clearly labelled; never collects card details. */
export default async function FakePay({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  const i = await tx('service', (db) => payments.intentByRef(db, ref));
  if (!i) notFound();
  return (
    <div style={{ minHeight: '70vh', background: '#2a1036', color: '#fff', padding: '40px 16px' }}>
      <div style={{ maxWidth: 460, margin: '0 auto' }} className="stack">
        <div className="chip test">FakePay · sandbox provider</div>
        <h1 style={{ fontSize: 40, color: '#fff' }}>{formatMoney(i.amount_minor, i.currency, 'en-US', { showCode: true })}</h1>
        <p>Test payment for “{i.title}”. No card details are collected. Choose what the provider should report:</p>
        <p className="small" style={{ opacity: 0.8 }}>Status now: <b data-testid="pay-status">{i.status}</b> · expires {new Date(i.checkout_expires_at).toISOString().slice(11, 16)} UTC</p>
        <FakePayButtons refId={ref} slug={i.slug} />
      </div>
    </div>
  );
}
