'use client';
import { useState } from 'react';
import { api } from './ClientBits';
export function SupportForm() {
  const [s, setS] = useState(''); const [b, setB] = useState(''); const [done, setDone] = useState<string | null>(null);
  return (
    <form className="card flat stack" style={{ maxWidth: 640 }} onSubmit={async (e) => { e.preventDefault(); try { await api('/api/support', { subject: s, body: b }); setDone('Thanks — a person will reply by email.'); } catch (x) { setDone((x as Error).message); } }}>
      <h2 style={{ fontSize: 24 }}>Contact support</h2>
      <div><label htmlFor="ss">Subject</label><input id="ss" value={s} onChange={(e) => setS(e.target.value)} required /></div>
      <div><label htmlFor="sb">What happened?</label><textarea id="sb" value={b} onChange={(e) => setB(e.target.value)} required /></div>
      <button className="btn">Send</button>{done && <p role="status">{done}</p>}
    </form>
  );
}
