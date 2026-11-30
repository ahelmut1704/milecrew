import { tx, views } from '@milecrew/server';
import { handler } from '@/lib/api';
export const GET = handler(async () => ({ challenges: await tx(null, (db) => views.listPublicChallenges(db)) }));
