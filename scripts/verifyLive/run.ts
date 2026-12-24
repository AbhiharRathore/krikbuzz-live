import { existsSync } from 'node:fs';
import { verify, type Result } from './verify';

// npm run verify:live -- https://krikbuzz-live-mpre.onrender.com
//
// Each run leaves one fan ("Live check"), one guess and one chat message in the match.

const url = process.argv[2]?.replace(/\/+$/, '');
if (!url || !/^https?:\/\//.test(url)) {
  console.error('Which website? For example: npm run verify:live -- http://localhost:3000');
  process.exit(1);
}

if (existsSync('.env')) process.loadEnvFile('.env');
const { LIVE_ADMIN_EMAIL: email, LIVE_ADMIN_PASSWORD: password } = process.env;

const SIGNS = { ok: 'ok  ', failed: 'FAIL', skipped: 'skip' };
const count = { ok: 0, failed: 0, skipped: 0 };

await verify({
  url,
  admin: email && password ? { email, password } : null,
  awayMs: 3000,
  report({ row, check, outcome, why }: Result) {
    count[outcome]++;
    console.log(`${SIGNS[outcome]}  ${row}  ${check}${why ? `\n      ${why}` : ''}`);
  },
});

console.log(`\n${count.ok} ok, ${count.failed} failed, ${count.skipped} not checked.`);
if (count.skipped)
  console.log('Put LIVE_ADMIN_EMAIL and LIVE_ADMIN_PASSWORD in .env to check all.');
console.log('POST /api/matches/:id/ask is not built yet, so nothing here checks it.');
process.exitCode = count.failed + count.skipped === 0 ? 0 : 1;
