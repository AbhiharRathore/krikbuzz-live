/**
 * Asks the real AI the questions in questions.ts, lets it write 500 lines of commentary, and
 * writes docs/EVALS.md. Needs LLM_API_KEY, LLM_BASE_URL and LLM_MODEL in .env, and no database.
 *
 *   npm run eval
 *
 * It takes about 15 minutes, because the free plan has a limit for each minute. The part "What was
 * found by reading" is empty afterwards: somebody has to read the new answers and lines.
 */
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import type pg from 'pg';
import { createLlm } from '../src/ai/llm';
import { type AlwaysReplies, askAll, writeLines } from './collect';
import { firstBalls } from './match';
import { ASKED_AFTER, QUESTIONS } from './questions';
import { reportOf } from './report';

const LINES = 500;
/** Below the 15 calls a minute of the free plan, because the live website needs some, too. */
const BETWEEN_CALLS_MS = 5000;
const MOST_TRIES = 5;

if (existsSync('.env')) process.loadEnvFile('.env');
const { LLM_API_KEY: apiKey, LLM_BASE_URL: baseUrl, LLM_MODEL: model } = process.env;
if (!apiKey || !baseUrl || !model) {
  console.error('Put LLM_API_KEY, LLM_BASE_URL and LLM_MODEL in .env first.');
  process.exit(1);
}

// The hourly budget is in the database. This one always has a call left.
const noLimit = { query: async () => ({ rows: [{ calls: 1 }] }) } as unknown as pg.Pool;
const hourly = { ask: 1000, moderation: 0, commentary: 1000, summary: 0 };
let calls = 0;
let failed = 0;
let nextCallAt = 0;

const patient: AlwaysReplies = async (...call) => {
  for (let i = 0; i < MOST_TRIES; i++) {
    await sleep(Math.max(0, nextCallAt - Date.now()));
    nextCallAt = Date.now() + BETWEEN_CALLS_MS;
    calls++;
    // A new one every time, because it stays silent for 10 minutes after "too many".
    const reply = await createLlm(noLimit, { apiKey, baseUrl, model, hourly })(...call);
    if (reply !== null) return reply;
    failed++;
    nextCallAt += 20_000;
  }
  console.error(`The AI did not reply ${MOST_TRIES} times in a row. Nothing was written.`);
  process.exit(1);
};

console.log(`${QUESTIONS.length} questions …`);
const asked = await askAll(QUESTIONS, await firstBalls(ASKED_AFTER), patient);
console.log(`${LINES} lines of commentary …`);
const lines = await writeLines(LINES, patient);
const day = new Date().toLocaleDateString('en-GB', {
  ...{ day: 'numeric', month: 'short', year: 'numeric' },
});
const report = reportOf({ model, day, calls, failed, asked, lines });
await writeFile('docs/EVALS.md', report);
console.log(report.split('\n## What was found')[0]);
console.log('Now read docs/EVALS.md, and write down what is wrong in it.');
