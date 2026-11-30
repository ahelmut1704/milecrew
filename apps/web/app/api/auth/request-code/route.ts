import { auth } from '@milecrew/server';
import { handler, jsonBody } from '@/lib/api';
import { clientIp } from '@/lib/session';
export const POST = handler(async (req) => auth.requestCode(await jsonBody(req, 10_000), await clientIp()));
