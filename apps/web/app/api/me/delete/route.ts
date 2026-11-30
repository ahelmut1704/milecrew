import { NextResponse } from 'next/server';
import { auth, tx, privacy, AppError } from '@milecrew/server';
import { handler, jsonBody } from '@/lib/api';
import { getActor, SESSION_COOKIE } from '@/lib/session';
export const POST = handler(async (req) => {
  const actor = auth.requireActor(await getActor());
  const b = await jsonBody(req, 1000);
  if (b.confirm !== 'DELETE') throw new AppError('invalid', 'Type DELETE to confirm');
  await tx('service', (db) => privacy.deleteAccount(db, actor));
  const res = NextResponse.json({ deleted: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
});
