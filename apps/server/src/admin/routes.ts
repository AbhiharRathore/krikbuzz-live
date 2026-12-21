import { Router } from 'express';
import type { AppDeps } from '../app';
import { requireAuth, requireRole } from '../auth/middleware';
import { HttpError } from '../errors';

export function adminRoutes({ jwtSecret }: AppDeps): Router {
  const router = Router();

  // Stub: the access rules are real, the actions come in task 2.2.
  router.post('/:id/simulate', requireAuth(jwtSecret), requireRole('admin'), () => {
    throw new HttpError(501, 'not_implemented', 'Simulator controls are not built yet');
  });

  return router;
}
