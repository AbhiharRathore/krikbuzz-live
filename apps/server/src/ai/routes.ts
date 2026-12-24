import { json, Router } from 'express';
import { z } from 'zod';
import type { AppDeps } from '../app';
import { requireAuth } from '../auth/middleware';
import { countAttempt } from '../chat/rateLimiter';
import { parseBody } from '../errors';
import { requireMatch } from '../matches/requireMatch';
import { answerQuestion } from './ask';

const LIMIT = { kind: 'ask', most: 10, withinMs: 60_000 } as const;

const askBody = z.object({ question: z.string().trim().min(1).max(500) });

export function askRoutes({ pool, jwtSecret, ring, llm }: AppDeps): Router {
  const router = Router();

  router.post(
    '/:id/ask',
    requireAuth(jwtSecret), // 401
    requireMatch(pool), // 404
    json(), // 400
    async (req, res) => {
      const { question } = parseBody(askBody, req.body);
      await countAttempt(pool, req.user!.id, LIMIT); // 429
      res.json(await answerQuestion(question, ring, llm));
    },
  );

  return router;
}
