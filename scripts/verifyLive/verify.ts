import { z } from 'zod';
import { checkAccounts } from './accounts';
import { type Answer, type Ball, BALL, createClient, expectAnswer, expectRefusal } from './client';
import { checkAsk, checkChat, checkGuesses, checkSimulate } from './playing';
import { checkHealth, checkMatches, checkSocket } from './reading';

export interface Login {
  email: string;
  password: string;
}

export interface Result {
  /** The line of the contract in the README. */
  row: string;
  check: string;
  outcome: 'ok' | 'failed' | 'skipped';
  /** Also for a check that is "ok", but not quite as it should be. */
  why?: string;
}

interface Options {
  /** The website, without a slash at the end. */
  url: string;
  /** The login for /simulate. Without it, that one check is skipped. */
  admin: Login | null;
  /** How long the connection is away before it comes back. */
  awayMs: number;
  report(result: Result): void;
}

export type Run = ReturnType<typeof createRun>;

export const DEMO = 'matches/demo';
export const NOWHERE = 'matches/no-such-match';

// Only for finding a place to start, so a `seq` sent as text is no problem here. The check of
// /balls is the one that must complain about it, and not all the others.
const ANY_BALLS = z.object({ balls: z.array(BALL.extend({ seq: z.coerce.number() })) });

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** What every check needs. */
function createRun(url: string, report: Options['report']) {
  const { ask, listen } = createClient(url);
  return {
    ask,
    listen,
    report,
    /** The new fan. `checkAccounts` fills this in. */
    token: '',
    userId: 0,

    /** `run` throws what is wrong. What it returns is only worth mentioning. */
    async check(row: string, name: string, run: () => Promise<string | void>): Promise<void> {
      try {
        const why = await run();
        report({ row, check: name, outcome: 'ok', ...(why && { why }) });
      } catch (err) {
        report({ row, check: name, outcome: 'failed', why: reason(err) });
      }
    },

    /** Every one of these requests must be refused. If one is not, the error has its name. */
    async refuseAll(
      requests: Record<string, () => Promise<Answer>>,
      status: number,
      code?: string,
    ): Promise<void> {
      for (const [name, request] of Object.entries(requests)) {
        try {
          expectRefusal(await request(), status, code);
        } catch (err) {
          throw new Error(`${name}: ${reason(err)}`);
        }
      }
    },

    async newestBall(): Promise<Ball> {
      const newest = expectAnswer(await ask(`${DEMO}/balls`), 200, ANY_BALLS).balls.at(-1);
      if (!newest) throw new Error('no ball has been bowled yet');
      return newest;
    },
  };
}

/** Goes through the whole contract, as a new fan. One failure never stops the other checks. */
export async function verify({ url, admin, awayMs, report }: Options): Promise<void> {
  const run = createRun(url, report);
  await checkAccounts(run);
  await Promise.all([
    checkHealth(run),
    checkMatches(run),
    checkSocket(run, awayMs),
    checkGuesses(run),
    checkChat(run),
    checkAsk(run),
    checkSimulate(run, admin),
  ]);
}
