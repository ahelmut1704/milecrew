import { NextResponse } from 'next/server';
import { auth, env } from '@milecrew/server';
import { handler, jsonBody } from '@/lib/api';
import { anonId, clientIp, SESSION_COOKIE } from '@/lib/session';

/** Verifies the code, returns a bearer token (mobile) and sets an httpOnly cookie (web). */
export const POST = handler(async (req) => {
  const body = await jsonBody(req, 10_000);
  const anon = body.anonId ?? (await anonId());
  const r = await auth.verifyCode({ ...body, anonId: anon ?? undefined }, { ip: await clientIp(), locale: body.locale, timeZone: body.timeZone, units: body.units });
  const res = NextResponse.json({ token: r.token, userId: r.userId, isNew: r.isNew });
  res.cookies.set(SESSION_COOKIE, r.token, { httpOnly: true, sameSite: 'lax', secure: env.webUrl.startsWith('https://'), path: '/', maxAge: 60 * 86400 });
  return res;
});
