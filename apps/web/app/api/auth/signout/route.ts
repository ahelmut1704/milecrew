import { NextResponse } from 'next/server';
import { auth } from '@milecrew/server';
import { handler } from '@/lib/api';
import { getToken, SESSION_COOKIE } from '@/lib/session';
export const POST = handler(async () => {
  const t = await getToken();
  if (t) await auth.signOut(t);
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
});
