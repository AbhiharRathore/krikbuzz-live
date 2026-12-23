import { pointsFor, runsToBucket } from '@krikbuzz/shared/buckets';
import { isInningsOver, runsInOver } from '@krikbuzz/shared/scoring';
import type { Ball, Bucket } from '@krikbuzz/shared/types';
import type pg from 'pg';
import { openOver } from '../matches/openOver';
import type { Bus } from '../realtime/bus';
import { createRolls, getCommit, revealRoll } from '../simulator/rolls';
import { BUCKETS } from './repo';

// What a ball means for the predictions. All of it happens in the transaction that stores the
// ball, so a crash can never leave an over bowled but not scored.

/** Says which over can be predicted now, and makes sure that its promise is public first. */
export async function announceOpenOver(
  client: pg.ClientBase,
  bus: Bus,
  matchId: string,
  ball: Ball,
): Promise<void> {
  const open = openOver(ball);
  // The next match can be predicted before it starts, so its seeds must be chosen by now.
  // Otherwise we could pick them after seeing the votes.
  if (open.cycle > ball.cycle) await createRolls(client, matchId, open.cycle);
  const commit = await getCommit(client, matchId, open);
  await bus.publish(client, { type: 'prediction_window', ...open, commit });
}

/** After the last ball of an over: gives the points, and shows the seed. */
export async function finishOver(
  client: pg.ClientBase,
  bus: Bus,
  matchId: string,
  { cycle, innings, over, score }: Ball,
): Promise<void> {
  const id = [matchId, cycle, innings, over];
  const { rows: balls } = await client.query<Pick<Ball, 'runsBat' | 'extraRuns'>>(
    `SELECT runs_bat AS "runsBat", extra_runs AS "extraRuns" FROM balls
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4`,
    id,
  );
  const actualRuns = runsInOver(balls);
  const bucket = runsToBucket(actualRuns);
  const points = Object.fromEntries(BUCKETS.map((b: Bucket) => [b, pointsFor(b, bucket)]));
  await client.query(
    `UPDATE predictions
     SET status = 'scored', actual_runs = $5, points = ($6::jsonb ->> bucket)::smallint
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4 AND status = 'pending'`,
    [...id, actualRuns, points],
  );
  if (isInningsOver(score)) {
    await client.query(
      `UPDATE predictions SET status = 'void', points = 0
       WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over > $4 AND status = 'pending'`,
      id,
    );
  }
  const roll = await revealRoll(client, matchId, { cycle, innings, over });
  await bus.publish(client, {
    ...{ type: 'over_scored', cycle, innings, over, actualRuns, bucket },
    ...roll,
  });
}
