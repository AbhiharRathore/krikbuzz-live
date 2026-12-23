import { randomBytes } from 'node:crypto';
import { commitOf, type Outcome, rollOver } from '@krikbuzz/shared/roll';
import type { OverId, Roll } from '@krikbuzz/shared/types';
import type pg from 'pg';
import { OVERS_PER_INNINGS } from '../matches/openOver';
import { countVotes } from '../predictions/repo';

/**
 * Makes the secret seeds for all 40 overs of a match, each with its public promise. Does nothing
 * if the match has them already.
 */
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
): Promise<{ outcomes: Outcome[]; counts: string }> {
  const counts = await countVotes(client, matchId, { cycle, innings, over });
  const { rows } = await client.query<{ seed: string }>(
    `UPDATE over_rolls SET counts = $5
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4
     RETURNING seed`,
    [matchId, cycle, innings, over, counts],
  );
  if (!rows[0]) throw new Error(`There is no roll for ${cycle}.${innings}.${over}`);
  return { outcomes: await rollOver(rows[0].seed, { cycle, innings, over, counts }), counts };
}

/** The public promise for an over: the hash of its seed. */
export async function getCommit(
  client: pg.ClientBase,
  matchId: string,
  { cycle, innings, over }: OverId,
): Promise<string> {
  const { rows } = await client.query<{ commit: string }>(
    `SELECT commit FROM over_rolls
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4`,
    [matchId, cycle, innings, over],
  );
  if (!rows[0]) throw new Error(`There is no roll for ${cycle}.${innings}.${over}`);
  return rows[0].commit;
}

/** From now on the seed of this over may be shown to everybody. */
export async function revealRoll(
  client: pg.ClientBase,
  matchId: string,
  { cycle, innings, over }: OverId,
): Promise<{ seed: string; commit: string; counts: string }> {
  const { rows } = await client.query<{ seed: string; commit: string; counts: string }>(
    `UPDATE over_rolls SET revealed_at = now()
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4
     RETURNING seed, commit, counts`,
    [matchId, cycle, innings, over],
  );
  return rows[0]!;
}

/** The rolls of this match and the one before, and of the next one once it can be predicted. */
export async function listRolls(pool: pg.Pool, matchId: string): Promise<Roll[]> {
  const { rows } = await pool.query<Roll>(
    `SELECT r.cycle, r.innings, r.over,
       CASE WHEN r.revealed_at IS NOT NULL THEN 'finished'
            WHEN (r.cycle, r.innings, r.over) > (m.cycle, m.cur_innings, m.cur_over) THEN 'upcoming'
            WHEN r.counts IS NULL THEN 'not_played'
            WHEN r.cycle = m.cycle THEN 'live'
            ELSE 'abandoned' END AS status,
       r.commit, r.counts, CASE WHEN r.revealed_at IS NOT NULL THEN r.seed END AS seed
     FROM over_rolls r JOIN matches m ON m.id = r.match_id
     WHERE r.match_id = $1 AND r.cycle >= m.cycle - 1
     ORDER BY r.cycle, r.innings, r.over`,
    [matchId],
  );
  return rows;
}
