'use client';
import { useState } from 'react';
import { api } from '@/components/ClientBits';
export function StartCheckout({ enrollmentId }: { enrollmentId: string }) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="stack">
      <button className="btn tape block" disabled={busy} onClick={async () => {
        setBusy(true); setErr(null);
        try { const r = await api<{ checkoutUrl: string }>('/api/payments/checkout', { enrollmentId }); location.href = r.checkoutUrl; } catch (x) { setErr((x as Error).message); setBusy(false); }
      }}>Go to test checkout</button>
      {err && <div className="notice warn" role="alert">{err}</div>}
    </div>
  );
}
