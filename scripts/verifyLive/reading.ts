import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { BALL, expectAnswer, expectNoGap, expectRefusal } from './client';
import { DEMO, NOWHERE, type Run } from './verify';

// The lines of the contract for which nobody needs an account.

const BALLS = z.object({ balls: z.array(BALL) });

export async function checkHealth(run: Run): Promise<void> {
  const { ask, check } = run;
  await check('GET /api/health', 'answers {"status":"ok"} and nothing else', async () => {
    expectAnswer(await ask('health'), 200, z.strictObject({ status: z.literal('ok') }));
  });
  const row = 'Everything under /api';
  await check(row, 'may be asked by any website', async () => {
    const allowed = (await ask('health')).headers.get('access-control-allow-origin');
    if (allowed !== '*') throw new Error(`Access-Control-Allow-Origin is ${allowed}`);
  });
  await check(row, 'an unknown address is a 404 in JSON', async () => {
    expectRefusal(await ask('no-such-page'), 404);
  });
}

export async function checkMatches(run: Run): Promise<void> {
  const { ask, check, refuseAll, newestBall } = run;
  await check('GET /api/matches', 'has the match "demo"', async () => {
    const shape = z.object({ matches: z.array(z.looseObject({ id: z.string() })) });
    const { matches } = expectAnswer(await ask('matches'), 200, shape);
    if (!matches.some(({ id }) => id === 'demo')) throw new Error('it is not there');
  });
  const row = 'GET /api/matches/:id/balls';
  await check(row, 'sends every ball after `since`, the oldest first', async () => {
    const since = Math.max(0, (await newestBall()).seq - 20);
    const answer = await ask(`${DEMO}/balls?since=${since}`);
    const { balls } = expectAnswer(answer, 200, BALLS);
    if (balls.length === 0) throw new Error('there are none');
    expectNoGap(balls, since);
  });
  await check(row, 'refuses a wrong `since`: 400', async () => {
    const wrong = ['abc', '-1', '1.5'];
    const requests = wrong.map((since) => [since, () => ask(`${DEMO}/balls?since=${since}`)]);
    await refuseAll(Object.fromEntries(requests), 400);
  });
  await check(row, 'does not know another match: 404', async () => {
    expectRefusal(await ask(`${NOWHERE}/balls`), 404);
  });
}

export async function checkSocket(run: Run, awayMs: number): Promise<void> {
  const { listen, check, newestBall } = run;
  const row = 'WS /ws';
  await check(row, 'sends what was missed, and goes on with new balls', async () => {
    const since = Math.max(0, (await newestBall()).seq - 5);
    const socket = listen(`matchId=demo&since=${since}`);
    const seen = [...(await socket.receive(8))];
    socket.drop();
    expectNoGap(seen, since);

    // The connection was lost. The next one goes on after the last ball.
    await sleep(awayMs);
    const last = seen.at(-1)!.seq;
    const again = listen(`matchId=demo&since=${last}`);
    const more = await again.receive(4);
    again.drop();
    expectNoGap(more, last);
  });
  await check(row, 'sends only new balls without `since`', async () => {
    const before = await newestBall();
    const socket = listen('matchId=demo');
    const [first] = await socket.receive(1);
    socket.drop();
    if (first!.seq <= before.seq) throw new Error(`ball ${first!.seq} is an old one`);
  });
  const codes = {
    'matchId=no-such-match': 4404,
    'matchId=demo&since=abc': 4400,
    'since=0': 4400,
  };
  const checks = Object.entries(codes).map(([query, code]) =>
    check(row, `closes ?${query} with ${code}`, async () => {
      const socket = listen(query);
      const got = await socket.closed().finally(() => socket.drop());
      if (got.code !== code) throw new Error(`it was ${got.code}`);
      if (got.lost) return `code ${code} was lost on the way, only the message arrived`;
    }),
  );
  await Promise.all(checks);
}
