import { tx, one } from '@milecrew/server';
import { handler } from '@/lib/api';
export const GET = handler(async () => ({ ok: !!(await tx('service', (db) => one(db, 'select 1 as ok'))), time: new Date().toISOString() }));
