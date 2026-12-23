import { json, Router } from 'express';
import { z } from 'zod';
import type { AppDeps } from '../app';
import { requireAuth } from '../auth/middleware';
import { parseBody } from '../errors';
import { OVERS_PER_INNINGS } from '../matches/openOver';
import { requireMatch } from '../matches/requireMatch';
import { listRolls } from '../simulator/rolls';
import { addPrediction, BUCKETS, getLeaderboard, listPredictions } from './repo';

// zod drops fields that are not listed, so nobody can choose the points or another user.
const predictionBody = z.object({
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z
    .int()
    .min(0)
    .max(OVERS_PER_INNINGS - 1),
  bucket: z.enum(BUCKETS),
});

export function predictionRoutes({ pool, jwtSecret }: AppDeps): Router {
  const router = Router();

  router.post(
    '/:id/predictions',
    requireAuth(jwtSecret), // 401
    requireMatch(pool), // 404
    json(), // 400
    async (req, res) => {
      const body = parseBody(predictionBody, req.body);
      const prediction = await addPrediction(pool, req.params.id, req.user!.id, body); // 409
      res.status(201).json({ prediction });
    },
  );

  router.get(
    '/:id/predictions',
    requireAuth(jwtSecret), // 401
    requireMatch(pool), // 404
    async (req, res) => {
      res.json({ predictions: await listPredictions(pool, req.params.id, req.user!.id) });
    },
  );

  router.get('/:id/leaderboard', requireMatch(pool), async (req, res) => {
    const onlyThisMatch = req.query.scope === 'match';
    res.json({ leaderboard: await getLeaderboard(pool, req.params.id, { onlyThisMatch }) });
  });

  router.get('/:id/rolls', requireMatch(pool), async (req, res) => {
    res.json({ rolls: await listRolls(pool, req.params.id) });
  });

  return router;
}
