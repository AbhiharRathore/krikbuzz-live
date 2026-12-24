import { json, Router } from 'express';
import { z } from 'zod';
import type { AppDeps } from '../app';
import { requireAuth } from '../auth/middleware';
import { HttpError, parseBody } from '../errors';
import { requireMatch } from '../matches/requireMatch';
import { aiObjects, isAbusive } from './moderation';
import { countAttempt } from './rateLimiter';
import { addMessage, listMessages } from './repo';

const LIMIT = { kind: 'chat', most: 5, withinMs: 10_000 } as const;

const chatBody = z.object({
  text: z
    .string()
    .trim()
    .max(280)
    .regex(/[^\p{C}\p{Z}]/u, 'There is nothing to read')
    .regex(/^[^\0]*$/, 'Postgres cannot store this character'),
});

export function chatRoutes({ pool, jwtSecret, bus, llm }: AppDeps): Router {
  const router = Router();

  router.post(
    '/:id/chat',
    requireAuth(jwtSecret), // 401
    requireMatch(pool), // 404
    json(), // 400
    async (req, res) => {
      const { text } = parseBody(chatBody, req.body);
      await countAttempt(pool, req.user!.id, LIMIT); // 429
      if (isAbusive(text) || (llm && (await aiObjects(llm, text)))) {
        throw new HttpError(422, 'message_blocked', 'Please keep the chat friendly');
      }
      const message = await addMessage(pool, bus, req.params.id, req.user!.id, text);
      res.status(201).json({ message });
    },
  );

  router.get('/:id/chat', requireMatch(pool), async (req, res) => {
    res.json({ messages: await listMessages(pool, req.params.id) });
  });

  return router;
}
