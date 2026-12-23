import express from 'express';
import type pg from 'pg';
import { adminRoutes } from './admin/routes';
import { authRoutes } from './auth/routes';
import { allowAnyOrigin } from './cors';
import { errorHandler, notFound } from './errors';
import { matchRoutes } from './matches/routes';
import type { Bus } from './realtime/bus';
import type { RingBuffer } from './realtime/ringBuffer';

export interface AppDeps {
  pool: pg.Pool;
  jwtSecret: string;
  /** The newest balls of the demo match. */
  ring: RingBuffer;
  /** Announces the balls an admin asks for. */
  bus: Bus;
}

export function createApp(deps: AppDeps): express.Express {
  const app = express();
  app.use('/api', allowAnyOrigin);

  // Contract (see README): the body is exactly this, with no extra fields.
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // The clock behind `serverTs`. With it, a client can work out how old a ball really is.
  app.get('/api/time', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ now: Date.now() });
  });

  app.use('/api/auth', authRoutes(deps));
  app.use('/api/matches', matchRoutes(deps));
  app.use('/api/matches', adminRoutes(deps));

  app.use('/api', notFound);
  app.use(errorHandler);
  return app;
}
