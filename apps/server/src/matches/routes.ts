import { deriveScoreboard, EMPTY_SCOREBOARD } from '@krikbuzz/shared/scoring';
import { Router } from 'express';
import type { AppDeps } from '../app';
import { HttpError } from '../errors';
import { TEAMS } from '../simulator/roster';
import { openOver } from './openOver';
import { parseSince } from './parseSince';
import { listMatches, type Match } from './repo';
import { requireMatch } from './requireMatch';

export function matchRoutes({ pool, ring }: AppDeps): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    res.json({ matches: (await listMatches(pool)).map(describeMatch) });
  });

  router.get('/:id/balls', requireMatch(pool), (req, res) => {
    const since = req.query.since === undefined ? 0 : parseSince(req.query.since);
    if (since === null) {
      throw new HttpError(400, 'invalid_request', 'since must be a whole number, 0 or more');
    }
    const { balls, truncated } = ring.after(since);
    // The balls are JSON already. Joining them is much cheaper than making 2,000 again.
    const list = balls.map((ball) => ball.text).join(',');
    res.type('json').send(`{"balls":[${list}]${truncated ? ',"truncated":true' : ''}}`);
  });

  return router;
}

/** What GET /api/matches shows. `state` is null until the first ball is bowled. */
function describeMatch({ state, currentOver, firstInnings, ...match }: Match) {
  const scoreboard = state ? deriveScoreboard(state.innings) : EMPTY_SCOREBOARD;
  const innings = state ? state.innings.innings : 1;
  return {
    ...match,
    teams: [TEAMS.a, TEAMS.b].map(({ name, shortName, color }) => ({ name, shortName, color })),
    innings,
    battingTeam: state ? battingTeam(match, state) : null,
    scoreboard,
    firstInnings: innings === 2 ? firstInnings : null,
    predictionWindow: openOver(
      state ? { cycle: match.cycle, innings, over: currentOver, score: scoreboard } : undefined,
    ),
  };
}

function battingTeam(
  { teamA, teamB }: Pick<Match, 'teamA' | 'teamB'>,
  { battingFirst, innings }: NonNullable<Match['state']>,
): string {
  const teamABats = (battingFirst === 'a') === (innings.innings === 1);
  return teamABats ? teamA : teamB;
}
