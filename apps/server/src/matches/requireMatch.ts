import type { RequestHandler } from 'express';
import type pg from 'pg';
import { HttpError } from '../errors';
import { matchExists } from './repo';

/** 404 unless the match in the path exists. */
export function requireMatch(pool: pg.Pool): RequestHandler<{ id: string }> {
  return async (req, _res, next) => {
    const matchId = req.params.id;
    if (!(await matchExists(pool, matchId))) {
      throw new HttpError(404, 'match_not_found', `There is no match "${matchId}"`);
    }
    next();
  };
}
