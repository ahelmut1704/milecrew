'use client';
import { useState } from 'react';
import { api } from '@/components/ClientBits';
export function FakePayButtons({ refId, slug }: { refId: string; slug: string }) {
  const [msg, setMsg] = useState<string | null>(null);
  const go = (outcome: string) => async () => {
    setMsg('Sending signed webhook…');
    await api('/api/sandbox/fakepay', { ref: refId, outcome });
    setMsg(outcome === 'captured' ? 'Payment captured by provider webhook. Returning…' : `Provider reported: ${outcome}.`);
    setTimeout(() => { location.href = `/c/${slug}`; }, 900);
  };
  return (
    <div className="stack" style={{ ['--s' as any]: '10px' }}>
      <button className="btn tape block" onClick={go('captured')}>Pay with test card (success)</button>
      <button className="btn ghost block" style={{ color: '#fff', borderColor: '#fff' }} onClick={go('failed')}>Simulate card declined</button>
      <button className="btn ghost block" style={{ color: '#fff', borderColor: '#fff' }} onClick={go('expired')}>Simulate checkout expired</button>
      {msg && <p role="status">{msg}</p>}
    </div>
  );
}
