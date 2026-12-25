import express from 'express';
import type pg from 'pg';
import { adminRoutes } from './admin/routes';
import type { Commentator } from './ai/commentary';
import type { Llm } from './ai/llm';
import { askRoutes } from './ai/routes';
import { authRoutes } from './auth/routes';
import { chatRoutes } from './chat/routes';
import { allowAnyOrigin } from './cors';
import { errorHandler, notFound } from './errors';
import { matchRoutes } from './matches/routes';
import { predictionRoutes } from './predictions/routes';
import { alertRoutes } from './push/routes';
import type { Bus } from './realtime/bus';
import type { RingBuffer } from './realtime/ringBuffer';
import type { AfterBall } from './simulator/ticker';

export interface AppDeps {
  pool: pg.Pool;
  jwtSecret: string;
  /** The newest balls of the demo match. */
  ring: RingBuffer;
  /** Announces chat messages, and the balls an admin asks for. */
  bus: Bus;
  /** Without it, everything works without AI. */
  llm?: Llm;
  /** For the balls an admin asks for. Without it, all commentary comes from templates. */
  commentator?: Commentator;
  /** Also for those balls. */
  afterBall?: AfterBall;
  /** The public key for wicket alerts. Without it, there are none. */
  pushKey?: string;
  /** The folder with the built website. Without it, only the API is served. */
  webDir?: string;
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
  app.use('/api/matches', predictionRoutes(deps));
  app.use('/api/matches', chatRoutes(deps));
  app.use('/api/matches', askRoutes(deps));
  app.use('/api/matches', alertRoutes(deps));
  app.use('/api/matches', adminRoutes(deps));

  app.use('/api', notFound);
  if (deps.webDir) app.use(express.static(deps.webDir, { setHeaders: setCaching }));
  app.use(errorHandler);
  return app;
}

/** Files in /assets have a new name whenever they change, so browsers can keep them for ever. */
function setCaching(res: express.Response, file: string): void {
  const keep = /[\\/]assets[\\/]/.test(file);
  res.set('Cache-Control', keep ? 'public, max-age=31536000, immutable' : 'no-cache');
}
