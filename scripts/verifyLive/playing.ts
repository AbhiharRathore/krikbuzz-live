import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { SESSION } from './accounts';
import { type Ball, expectAnswer, expectRefusal } from './client';
import { DEMO, type Login, NOWHERE, type Run } from './verify';

// Guessing, the ranking, the chat, questions and bowling: everything that needs an account.

const LEADERBOARD = z.object({
  leaderboard: z.array(
    z.object({
      rank: z.number().int().positive(),
      userId: z.number().int(),
      name: z.string().min(1),
      points: z.number().int().min(0),
    }),
  ),
});
const LAST_OVER = 19;

/** An over that nobody has bowled yet, with some time left. Null if there is none right now. */
function overToGuess({ innings, over }: Ball): { innings: number; over: number } | null {
  if (over + 2 <= LAST_OVER) return { innings, over: over + 2 };
  if (innings === 1) return { innings: 2, over: 1 };
  // In the last over of a match, innings 1 is the one of the next match.
  return over === LAST_OVER ? { innings: 1, over: 1 } : null;
}

export async function checkGuesses(run: Run): Promise<void> {
  const { ask, check, refuseAll, newestBall, token, userId } = run;
  const row = 'POST /api/matches/:id/predictions';
  const guess = (body: object | string, login = token, match = DEMO) =>
    ask(`${match}/predictions`, { token: login, body });
  const good = { innings: 1, over: 3, bucket: '0-5' };
  await check(row, 'needs a login: 401', async () => {
    const requests = {
      'no token': () => ask(`${DEMO}/predictions`, { body: good }),
      'a made-up token': () => guess(good, 'abc.def.ghi'),
      'no token, unknown match': () => ask(`${NOWHERE}/predictions`, { body: good }),
    };
    await refuseAll(requests, 401);
  });
  await check(row, 'does not know another match: 404', async () => {
    expectRefusal(await guess(good, token, NOWHERE), 404);
  });
  await check(row, 'refuses a wrong guess: 400', async () => {
    const wrong = {
      'another range': { ...good, bucket: '5-10' },
      'over 21': { ...good, over: 20 },
      'innings 3': { ...good, innings: 3 },
      'no over': { innings: 1, bucket: '0-5' },
      'broken JSON': '{"innings":',
    };
    const requests = Object.entries(wrong).map(([name, body]) => [name, () => guess(body)]);
    await refuseAll(Object.fromEntries(requests), 400);
  });
  await check(row, 'takes one guess for each over: 201, then 409', async () => {
    const shape = z.object({ prediction: z.looseObject({ bucket: z.literal('6-10') }) });
    const end = Date.now() + 60_000;
    while (Date.now() < end) {
      const over = overToGuess(await newestBall());
      const mine = { ...over, bucket: '6-10' };
      const first = over && (await guess(mine));
      // The innings may just have ended. Then this over is gone, and the next ball says more.
      if (!first || first.text.includes('over_locked')) {
        await sleep(1000);
        continue;
      }
      expectAnswer(first, 201, shape);
      expectRefusal(await guess({ ...mine, bucket: '0-5' }), 409, 'already_predicted');
      return;
    }
    throw new Error('no over could be guessed for a minute');
  });
  await check(row, 'refuses an over that has started: 409', async () => {
    const { innings, over } = await newestBall();
    expectRefusal(await guess({ innings, over, bucket: '0-5' }), 409, 'over_locked');
  });

  const ranking = 'GET /api/matches/:id/leaderboard';
  await check(ranking, 'has everybody who has guessed, best first', async () => {
    const answer = await ask(`${DEMO}/leaderboard`);
    const { leaderboard } = expectAnswer(answer, 200, LEADERBOARD);
    if (!leaderboard.some((entry) => entry.userId === userId)) {
      throw new Error('the new fan has guessed, but is not there');
    }
    const points = leaderboard.map((entry) => entry.points);
    if (points.some((n, i) => i > 0 && n > points[i - 1]!)) throw new Error('wrong order');
    if (leaderboard[0]!.rank !== 1) throw new Error(`the first rank is ${leaderboard[0]!.rank}`);
  });
  await check(ranking, 'does not know another match: 404', async () => {
    expectRefusal(await ask(`${NOWHERE}/leaderboard`), 404);
  });
}

export async function checkChat(run: Run): Promise<void> {
  const { ask, check, refuseAll, token } = run;
  const row = 'POST /api/matches/:id/chat';
  const say = (text: string) => ask(`${DEMO}/chat`, { token, body: { text } });
  await check(row, 'needs a login: 401', async () => {
    expectRefusal(await ask(`${DEMO}/chat`, { body: { text: 'Hello' } }), 401);
  });
  await check(row, 'refuses an empty or endless message: 400', async () => {
    const requests = {
      'an empty one': () => say(''),
      'only spaces': () => say('   '),
      'no text': () => ask(`${DEMO}/chat`, { token, body: {} }),
      '281 letters': () => say('a'.repeat(281)),
    };
    await refuseAll(requests, 400);
  });
  await check(row, 'takes a message: 201', async () => {
    const shape = z.object({ message: z.looseObject({ text: z.literal('Good ball!') }) });
    expectAnswer(await say('Good ball!'), 201, shape);
  });
  // Blocked messages count too, so the limit is reached without filling the chat.
  await check(row, 'blocks abuse: 422', async () => {
    const again = () => say('you idiot');
    await refuseAll({ first: again, second: again, third: again, fourth: again }, 422);
  });
  await check(row, 'stops the sixth message within 10 seconds: 429', async () => {
    expectRefusal(await say('Good ball!'), 429);
  });
}

export async function checkAsk(run: Run): Promise<void> {
  const { ask, check, refuseAll, token } = run;
  const row = 'POST /api/matches/:id/ask';
  const shape = z.object({ answer: z.string().min(1) });
  const put = (question: unknown) => ask(`${DEMO}/ask`, { token, body: { question } });
  await check(row, 'needs a login: 401', async () => {
    expectRefusal(await ask(`${DEMO}/ask`, { body: { question: 'Score?' } }), 401);
  });
  await check(row, 'refuses an empty question: 400', async () => {
    await refuseAll({ 'an empty one': () => put(''), 'a number': () => put(5) }, 400);
  });
  await check(row, 'knows the score: 200', async () => {
    const { answer } = expectAnswer(await put('What is the score?'), 200, shape);
    if (!/\d/.test(answer)) throw new Error(`there is no number in "${answer}"`);
  });
  await check(row, 'answers without a made-up number if it cannot know: 200', async () => {
    const { answer } = expectAnswer(await put('Who won the World Cup of 2011?'), 200, shape);
    if (/\d|india/i.test(answer)) throw new Error(`it says "${answer}"`);
  });
  // The README says 10 a minute. Two are used up, and the score needs no AI.
  await check(row, 'stops the 11th question in a minute: 429', async () => {
    for (let i = 3; i <= 10; i++) expectAnswer(await put('What is the score?'), 200, shape);
    expectRefusal(await put('What is the score?'), 429);
  });
}

export async function checkSimulate(run: Run, admin: Login | null): Promise<void> {
  const { ask, check, token } = run;
  const row = 'POST /api/matches/:id/simulate';
  const path = `${DEMO}/simulate`;
  await check(row, 'needs a login: 401', async () => {
    expectRefusal(await ask(path, { method: 'POST' }), 401);
  });
  await check(row, 'is not for fans: 403', async () => {
    expectRefusal(await ask(path, { method: 'POST', token }), 403);
  });
  const name = 'bowls for an admin, with or without a body: 200';
  if (!admin) {
    return run.report({ row, check: name, outcome: 'skipped', why: 'there is no admin login' });
  }
  await check(row, name, async () => {
    const login = expectAnswer(await ask('auth/login', { body: admin }), 200, SESSION);
    for (const body of [undefined, {}]) {
      const answer = await ask(path, { method: 'POST', token: login.token, body });
      expectAnswer(answer, 200, z.looseObject({}));
    }
  });
}
