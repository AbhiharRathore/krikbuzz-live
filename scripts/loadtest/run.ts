/**
 * Lets 50 fans follow the live match, and says how well they were served.
 *
 *   npm run loadtest -- https://krikbuzz-live-mpre.onrender.com 120
 *
 * The second value is the time in seconds. During the run, 10 fans lose their connection.
 */
import { setTimeout as sleep } from 'node:timers/promises';
import { Fan } from './fan';
import { summarise, type Wait } from './report';

const FANS = 50;
const DROPPED = 10;

/** How far the server's clock is ahead, from the quickest of 10 answers. */
async function askClock(url: string): Promise<{ aheadMs: number; uncertainMs: number }> {
  let best = { aheadMs: 0, uncertainMs: Infinity };
  for (let i = 0; i < 10; i++) {
    const asked = Date.now();
    const { now } = (await (await fetch(`${url}/api/time`)).json()) as { now: number };
    const uncertainMs = (Date.now() - asked) / 2;
    if (uncertainMs < best.uncertainMs) best = { aheadMs: now - asked - uncertainMs, uncertainMs };
  }
  return best;
}

interface Loss {
  at: number;
  /** "goodbye" if the server said so, "code 1006" if it was closed, or "silence" if it went dead. */
  how: string;
  /** The time since this fan's latest ball. */
  silentMs: number;
  /** From that ball to the next one, so with the time it takes to reconnect. */
  waitMs: number;
}

/** Connections that were lost within 5 seconds of each other probably have the same cause. */
function lossesTogether(fans: Fan[]): Loss[][] {
  const losses = fans.flatMap(({ events, arrivals }) =>
    events.flatMap(({ at, what }, i): Loss[] => {
      const how = /^lost: (.*)/.exec(what)?.[1];
      if (!how || events[i - 1]?.what === 'dropped by the test') return [];
      const latest = arrivals.filter((ball) => ball.at <= at).at(-1)?.at ?? at;
      const next = arrivals.find((ball) => ball.at > at)?.at ?? at;
      return [{ at, how, silentMs: at - latest, waitMs: next - latest }];
    }),
  );
  const groups: Loss[][] = [];
  for (const loss of losses.sort((a, b) => a.at - b.at)) {
    const group = groups.at(-1);
    if (group && loss.at - group.at(-1)!.at < 5000) group.push(loss);
    else groups.push([loss]);
  }
  return groups;
}

async function main(url: string, seconds: number): Promise<void> {
  const start = Date.now();
  const since = (at: number) => `${((at - start) / 1000).toFixed(1)} s`;
  const fans: Fan[] = [];
  for (let i = 0; i < FANS; i++) {
    fans.push(new Fan(url));
    await sleep(20);
  }
  for (let i = 0; i < DROPPED; i++) {
    await sleep((seconds * 1000) / (DROPPED + 1));
    fans[i]!.drop();
  }
  await sleep(Math.max(0, start + seconds * 1000 - Date.now()));

  // Everybody gets time to receive the newest ball. What comes after it does not count.
  const newest = Math.max(...fans.map((fan) => fan.lastSeq));
  for (let i = 0; i < 100 && fans.some((fan) => fan.lastSeq < newest); i++) await sleep(100);
  const losses = lossesTogether(fans);
  for (const fan of fans) fan.leave();
  const logs = fans.map((fan) => ({
    ...fan,
    arrivals: fan.arrivals.filter((ball) => ball.seq <= newest),
  }));

  const clock = await askClock(url);
  const result = summarise(logs, clock.aheadMs);
  const ms = (value: number) => `${Math.round(value)} ms`;
  const three = (s: { median: number; p95: number; max: number }) =>
    `${ms(s.median)} / ${ms(s.p95)} / ${ms(s.max)}`;

  console.log(`
Started ${new Date(start).toISOString()}, ${seconds} s, ${url}

| Measured | Result |
|---|---|
| Fans | ${result.fans}, of whom ${DROPPED} were dropped once by the test |
| Balls bowled | ${result.balls} |
| Balls missing / repeated / out of order | ${result.missing} / ${result.repeated} / ${result.outOfOrder} |
| Delay from bowled to received (median / p95 / longest) | ${three(result.delay)} |
| From the first fan to the last (median / p95 / longest) | ${three(result.spread)} |
| Longest time between two balls on the server | ${ms(result.longestPause)} |
| **Longest wait between two balls, any fan** | **${ms(result.longestWait.ms)}** |
| Longest wait, fans dropped by the test | ${ms(result.longestWaitWhenDropped.ms)} |

The delay is accurate to ${ms(clock.uncertainMs)}. The server's clock was ${ms(clock.aheadMs)} ahead.`);

  console.log('\nLost connections, apart from the ones the test dropped:');
  for (const group of losses) {
    const range = (of: number[]) => `${ms(Math.min(...of))} to ${ms(Math.max(...of))}`;
    console.log(
      `  ${since(group[0]!.at)} to ${since(group.at(-1)!.at)}: ${group.length} fans,`,
      `${[...new Set(group.map((loss) => loss.how))].join(' or ')},`,
      `last ball ${range(group.map((loss) => loss.silentMs))} before,`,
      `${range(group.map((loss) => loss.waitMs))} from that ball to the next`,
    );
  }

  const story = (name: string, wait: Wait) => {
    if (wait.fan < 0) return;
    console.log(`\n${name}: fan ${wait.fan}, from ${since(wait.from)} to ${since(wait.to)}`);
    for (const { at, what } of fans[wait.fan]!.events) {
      if (at >= wait.from && at <= wait.to) console.log(`  ${since(at)}  ${what}`);
    }
  };
  story('The longest wait', result.longestWait);
  story('The longest wait after a drop', result.longestWaitWhenDropped);
}

const [url, seconds = '120'] = process.argv.slice(2);
if (!url) throw new Error('Usage: npm run loadtest -- <url> [seconds]');
await main(url.replace(/\/$/, ''), Number(seconds));
