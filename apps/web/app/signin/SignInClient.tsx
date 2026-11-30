'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { EmailSignIn } from '@/components/EmailSignIn';

function Inner({ devHint }: { devHint: boolean }) {
  const router = useRouter();
  const next = useSearchParams().get('next') ?? '/me';
  return (
    <div className="wrap stack" style={{ paddingTop: 40, maxWidth: 480 }}>
      <span className="eyebrow">Sign in or create an account</span>
      <h1 style={{ fontSize: 44 }}>Welcome back to your crew</h1>
      <div className="card"><EmailSignIn onDone={() => { router.push(next.startsWith('/') ? next : '/me'); router.refresh(); }} devHint={devHint} /></div>
      <p className="small muted">Lost access to your email? Contact support from the Help page — we’ll verify ownership before moving your account.</p>
    </div>
  );
}
export function SignInClient({ devHint }: { devHint: boolean }) { return <Suspense><Inner devHint={devHint} /></Suspense>; }
