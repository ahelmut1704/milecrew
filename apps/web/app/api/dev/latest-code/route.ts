import { auth, env, AppError } from '@milecrew/server';
import { handler } from '@/lib/api';
/** LOCAL DEVELOPMENT ONLY: read the last sign-in code from the outbox (no email provider locally). 404 in production. */
export const GET = handler(async (req) => {
  if (!env.exposeDevTools || env.mailTransport !== 'outbox') throw new AppError('not_found', 'Not found');
  const email = new URL(req.url).searchParams.get('email') ?? '';
  return { code: await auth.devLatestCode(email) };
});
