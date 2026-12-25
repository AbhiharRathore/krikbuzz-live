import { json, Router } from 'express';
import { z } from 'zod';
import type { AppDeps } from '../app';
import { requireAuth, requireRole } from '../auth/middleware';
import { parseBody } from '../errors';
import { requireMatch } from '../matches/requireMatch';
import { setSpeed, startNewMatch } from '../simulator/controls';
import { step } from '../simulator/step';

const simulateBody = z.discriminatedUnion(
  'action',
  [
    z.object({ action: z.literal('step').default('step') }),
    z.object({ action: z.literal('speed'), intervalMs: z.int().min(500).max(2500) }),
    z.object({ action: z.literal('new_match') }),
  ],
  { error: 'must be step, speed or new_match' },
);

export function adminRoutes(deps: AppDeps): Router {
  const { pool, jwtSecret, bus, commentator, afterBall } = deps;
  const router = Router();

  router.post(
    '/:id/simulate',
    requireAuth(jwtSecret), // 401
    requireRole('admin'), // 403
    requireMatch(pool), // 404
    json(), // 400
    async (req, res) => {
      const body = parseBody(simulateBody, req.body);
      const { action } = body;
      const matchId = req.params.id;
      if (action === 'speed') {
        const until = await setSpeed(pool, matchId, body.intervalMs);
        res.json({ action, intervalMs: body.intervalMs, resetsAt: until.getTime() });
      } else {
        const bowl = action === 'step' ? step : startNewMatch;
        const ball = await bowl(pool, bus, matchId, commentator);
        res.json({ action, ball });
        if (ball) void afterBall?.(ball);
      }
    },
  );

  return router;
}
