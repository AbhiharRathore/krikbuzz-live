import { randomBytes } from 'node:crypto';
import { commitOf, type Outcome, rollOver } from '@krikbuzz/shared/roll';
import type pg from 'pg';

const OVERS_PER_INNINGS = 20;

export interface OverId {
  cycle: number;
  innings: number;
  over: number;
}

/** Makes the secret seeds for all 40 overs of a match, each with its public promise. */
export async function createRolls(
  client: pg.ClientBase,
  matchId: string,
  cycle: number,
): Promise<void> {
  const rolls = await Promise.all(
    Array.from({ length: 2 * OVERS_PER_INNINGS }, async (_, i) => {
      const seed = randomBytes(32).toString('hex');
      const innings = i < OVERS_PER_INNINGS ? 1 : 2;
      return { innings, over: i % OVERS_PER_INNINGS, seed, commit: await commitOf(seed) };
    }),
  );
  await client.query(
    `INSERT INTO over_rolls (match_id, cycle, innings, over, seed, commit)
     SELECT $1, $2, r.innings, r.over, r.seed, r.commit
     FROM jsonb_to_recordset($3) AS r(innings SMALLINT, over SMALLINT, seed TEXT, commit TEXT)
     ON CONFLICT DO NOTHING`,
    [matchId, cycle, JSON.stringify(rolls)],
  );
}

/** Freezes the votes for an over and rolls it. The caller must hold the match row lock. */
export async function rollWithVotes(
  client: pg.ClientBase,
  matchId: string,
  { cycle, innings, over }: OverId,
): Promise<Outcome[]> {
  const { rows } = await client.query<{ seed: string; counts: string }>(
    `UPDATE over_rolls SET counts = (
       SELECT concat_ws('-', count(*) FILTER (WHERE bucket = '0-5'),
         count(*) FILTER (WHERE bucket = '6-10'), count(*) FILTER (WHERE bucket = '11+'))
       FROM predictions p
       WHERE p.match_id = $1 AND p.cycle = $2 AND p.innings = $3 AND p.over = $4)
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4
     RETURNING seed, counts`,
    [matchId, cycle, innings, over],
  );
  const roll = rows[0];
  if (!roll) throw new Error(`There is no roll for ${cycle}.${innings}.${over}`);
  return rollOver(roll.seed, { cycle, innings, over, counts: roll.counts });
}

/** From now on the seed of this over may be shown to everybody. */
export async function revealRoll(
  client: pg.ClientBase,
  matchId: string,
  { cycle, innings, over }: OverId,
): Promise<void> {
  await client.query(
    `UPDATE over_rolls SET revealed_at = now()
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4`,
    [matchId, cycle, innings, over],
  );
}
