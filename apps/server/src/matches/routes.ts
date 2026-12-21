import { deriveScoreboard } from '@krikbuzz/shared/scoring';
import type { Scoreboard } from '@krikbuzz/shared/types';
import { Router } from 'express';
import type { AppDeps } from '../app';
import { HttpError } from '../errors';
import { openOver } from './openOver';
import { listBalls, listMatches, type Match, matchExists } from './repo';

const MAX_BALLS = 10_000;

const EMPTY_SCOREBOARD: Scoreboard = {
  runs: 0,
  wickets: 0,
  overs: '0.0',
  legalBalls: 0,
  runRate: 0,
  target: null,
  requiredRate: null,
};

export function matchRoutes({ pool }: Pick<AppDeps, 'pool'>): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    res.json({ matches: (await listMatches(pool)).map(describeMatch) });
  });

  router.get('/:id/balls', async (req, res) => {
    const since = parseSince(req.query.since);
    const matchId = req.params.id;
    if (!(await matchExists(pool, matchId))) {
      throw new HttpError(404, 'match_not_found', `There is no match "${matchId}"`);
    }
    // One more than the limit, to find out whether there are any left.
    const found = await listBalls(pool, matchId, since, MAX_BALLS + 1);
    if (found.length <= MAX_BALLS) {
      res.json({ balls: found });
      return;
    }
    const balls = found.slice(0, MAX_BALLS);
    res.json({ balls, hasMore: true, nextSince: balls.at(-1)!.seq });
  });

  return router;
}

/** What GET /api/matches shows. `state` is null until the first ball is bowled. */
function describeMatch({ state, ...match }: Match) {
  const { innings, over } = state ? openOver(state) : { innings: 1, over: 0 };
  return {
    ...match,
    innings: state ? state.innings.innings : 1,
    battingTeam: state ? battingTeam(match, state) : null,
    scoreboard: state ? deriveScoreboard(state.innings) : EMPTY_SCOREBOARD,
    predictionWindow: { innings, over },
  };
}

function battingTeam(
  { teamA, teamB }: Pick<Match, 'teamA' | 'teamB'>,
  { battingFirst, innings }: NonNullable<Match['state']>,
): string {
  const teamABats = (battingFirst === 'a') === (innings.innings === 1);
  return teamABats ? teamA : teamB;
}

/** A missing `since` means "from the start". Anything but a whole number of 0 or more is a 400. */
function parseSince(value: unknown): number {
  if (value === undefined) return 0;
  const since = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(since)) {
    throw new HttpError(400, 'invalid_request', 'since must be a whole number, 0 or more');
  }
  return since;
}
