import { execSync } from 'node:child_process';
export default async function () {
  // Fresh, deterministic demo data for every E2E run (dev database).
  execSync('pnpm db:reset', { cwd: '../..', stdio: 'inherit' });
}
