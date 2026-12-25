import { Agent } from 'node:https';
import { wicketText } from '@krikbuzz/shared/howOut';
import type { Ball } from '@krikbuzz/shared/types';
import type pg from 'pg';
import { sendNotification } from 'web-push';
import { TEAMS } from '../simulator/roster';

/** They prove to the push services that all messages come from the same website. */
export interface PushKeys {
  publicKey: string;
  privateKey: string;
}

/** What a browser gives to a website that may send it messages. */
export interface Subscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Sends a message to one browser. Fails with a `statusCode` if its push service says no. */
export type Deliver = (to: Subscription, message: string) => Promise<unknown>;

/** Whom the push services can ask if there is a problem. */
const CONTACT = 'https://krikbuzz-live-mpre.onrender.com';
const AT_ONCE = 5;
const GONE = [404, 410];

export function deliverWith(keys: PushKeys): Deliver {
  const options = {
    vapidDetails: { subject: CONTACT, ...keys },
    agent: new Agent({ keepAlive: true }),
    timeout: 10_000, // in ms
    TTL: 60, // in seconds: a phone that is off for longer does not get old news
    urgency: 'high' as const, // wakes up a phone that is asleep
    topic: 'wicket', // of two messages that wait for the same phone, only the newer one is kept
  };
  return (to, message) => sendNotification(to, message, options);
}

interface AlertsDeps {
  pool: pg.Pool;
  matchId: string;
  deliver: Deliver;
}

/** Tells a wicket to the fans. Call it with every ball of this server. It never throws. */
export function createAlerts({ pool, matchId, deliver }: AlertsDeps) {
  async function send(to: Subscription, message: string): Promise<void> {
    try {
      await deliver(to, message);
    } catch (err) {
      const { statusCode, message: reason } = err as Error & { statusCode?: number };
      if (GONE.includes(statusCode ?? 0)) {
        await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [to.endpoint]);
      } else {
        // Never the address: whoever has it knows where this fan can be reached.
        console.error('Wicket alert failed:', statusCode ?? '', reason);
      }
    }
  }

  return async (ball: Ball): Promise<void> => {
    if (!ball.wicket) return;
    try {
      const due = await takeDue(pool, matchId, ball.cycle);
      const message = JSON.stringify(alertFor(ball));
      const sendAll = async () => {
        for (let to = due.pop(); to; to = due.pop()) await send(to, message);
      };
      await Promise.all(Array.from({ length: AT_ONCE }, sendAll));
    } catch (err) {
      console.error('Wicket alerts failed:', err instanceof Error ? err.message : err);
    }
  };
}

/** Everybody who had no alert in the last minute. A second server that asks gets nobody. */
async function takeDue(pool: pg.Pool, matchId: string, cycle: number): Promise<Subscription[]> {
  await pool.query('DELETE FROM push_subscriptions WHERE match_id = $1 AND cycle < $2', [
    matchId,
    cycle,
  ]);
  const { rows } = await pool.query<Subscription>(
    `UPDATE push_subscriptions SET last_sent_at = now()
     WHERE match_id = $1 AND cycle = $2
       AND (last_sent_at IS NULL OR last_sent_at < now() - interval '1 minute')
     RETURNING endpoint, keys`,
    [matchId, cycle],
  );
  return rows;
}

function alertFor(ball: Ball): { title: string; body: string } {
  const { batter, score } = ball;
  const team = TEAMS.a.players.includes(batter) ? TEAMS.a : TEAMS.b;
  return {
    title: `Out! ${team.shortName} ${score.runs}/${score.wickets}`,
    body: `${wicketText(ball)} After ${score.overs} overs.`,
  };
}
