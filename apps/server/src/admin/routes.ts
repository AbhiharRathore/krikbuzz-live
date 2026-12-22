import { json, Router } from 'express';
import type { AppDeps } from '../app';
import { requireAuth, requireRole } from '../auth/middleware';
import { HttpError } from '../errors';
import { requireMatch } from '../matches/requireMatch';

export function adminRoutes({ pool, jwtSecret }: AppDeps): Router {
  const router = Router();

  // Stub: the access rules are real, the actions come in task 2.2.
  router.post(
    '/:id/simulate',
    requireAuth(jwtSecret), // 401
    requireRole('admin'), // 403
    requireMatch(pool), // 404
    json(), // 400
    () => {
      throw new HttpError(501, 'not_implemented', 'Simulator controls are not built yet');
    },
  );

  return router;
}
