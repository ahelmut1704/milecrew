import { NextResponse } from 'next/server';
import { AppError } from '@milecrew/server';
import { ZodError } from 'zod';
import { TransitionError } from '@milecrew/core';

/** Route-handler wrapper: consistent JSON errors, no stack traces or secrets in responses or logs. */
export function handler<T>(fn: (req: Request, ctx: any) => Promise<T | Response>) {
  return async (req: Request, ctx: any) => {
    try {
      const r = await fn(req, ctx);
      if (r instanceof Response) return r;
      return NextResponse.json(r ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export function errorResponse(e: unknown) {
  if (e instanceof AppError) return NextResponse.json({ error: e.code, message: e.message, details: e.details ?? null }, { status: e.status });
  if (e instanceof ZodError) return NextResponse.json({ error: 'invalid', message: 'Invalid input', details: e.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) }, { status: 400 });
  if (e instanceof TransitionError) return NextResponse.json({ error: 'conflict', message: e.message }, { status: 409 });
  const pg = e as { code?: string };
  if (pg?.code === '23505') return NextResponse.json({ error: 'conflict', message: 'Already exists' }, { status: 409 });
  if (pg?.code === '42501') return NextResponse.json({ error: 'forbidden', message: 'Not allowed' }, { status: 403 });
  console.error('[api] unexpected error', (e as Error)?.message);
  return NextResponse.json({ error: 'internal', message: 'Something went wrong' }, { status: 500 });
}

export async function jsonBody(req: Request, max = 2_000_000): Promise<any> {
  const len = Number(req.headers.get('content-length') ?? 0);
  if (len > max) throw new AppError('invalid', 'Payload too large');
  const text = await req.text();
  if (text.length > max) throw new AppError('invalid', 'Payload too large');
  try { return text ? JSON.parse(text) : {}; } catch { throw new AppError('invalid', 'Malformed JSON'); }
}
