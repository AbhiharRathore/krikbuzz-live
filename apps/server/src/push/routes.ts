import { json, Router } from 'express';
import { z } from 'zod';
import type { AppDeps } from '../app';
import { HttpError, parseBody } from '../errors';
import { requireMatch } from '../matches/requireMatch';

const MOST = 500; // in one match, so that a wicket never keeps the server busy for long

/** The push services of all browsers. A request to any other address could reach anything. */
const SERVICES =
  /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/;

const subscription = z.object({
  endpoint: z
    .url({ hostname: SERVICES })
    .regex(/^https:\/\/[^/:]+\//, 'must be https, without a port')
    .max(1000),
  keys: z.object({
    p256dh: z.string().regex(/^[\w-]{87}=?$/),
    auth: z.string().regex(/^[\w-]{22}={0,2}$/),
  }),
});

/** Alerts need no login, because the browser itself is the address. */
export function alertRoutes({ pool, pushKey }: AppDeps): Router {
  const router = Router();

  router.get('/:id/alerts', requireMatch(pool), (_req, res) => {
    res.json({ key: pushKey ?? null });
  });

  router.post('/:id/alerts', requireMatch(pool), json(), async (req, res) => {
    const { endpoint, keys } = parseBody(subscription, req.body);
    if (!pushKey) throw new HttpError(503, 'alerts_off', 'This server cannot send alerts');
    const { rows } = await pool.query<{ cycle: number }>(
      `INSERT INTO push_subscriptions (endpoint, keys, match_id, cycle)
       SELECT $1, $2, m.id, m.cycle FROM matches m WHERE m.id = $3 AND $4 >
         (SELECT count(*) FROM push_subscriptions p WHERE p.match_id = m.id AND p.cycle = m.cycle)
       ON CONFLICT (endpoint) DO UPDATE
         SET keys = EXCLUDED.keys, match_id = EXCLUDED.match_id, cycle = EXCLUDED.cycle
       RETURNING cycle`,
      [endpoint, keys, req.params.id, MOST],
    );
    if (!rows[0]) throw new HttpError(503, 'alerts_full', 'Too many fans have alerts already');
    res.status(201).json({ alerts: { cycle: rows[0].cycle } });
  });

  return router;
}
