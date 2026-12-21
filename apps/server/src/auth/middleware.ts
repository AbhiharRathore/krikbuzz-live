import type { RequestHandler } from 'express';
import { HttpError } from '../errors';
import { type AuthUser, type Role, verifyToken } from './tokens';

declare module 'express-serve-static-core' {
  interface Request {
    /** Set by requireAuth. */
    user?: AuthUser;
  }
}

/** 401 unless the request has a valid `Authorization: Bearer <token>` header. */
export function requireAuth(jwtSecret: string): RequestHandler {
  return (req, _res, next) => {
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
    const user = token ? verifyToken(token, jwtSecret) : null;
    if (!user) throw new HttpError(401, 'unauthorized', 'Log in first');
    req.user = user;
    next();
  };
}

/** 403 unless the user has this role. Use it after requireAuth. */
export function requireRole(role: Role): RequestHandler {
  return (req, _res, next) => {
    if (req.user?.role !== role) {
      throw new HttpError(403, 'forbidden', `Only the ${role} role can do this`);
    }
    next();
  };
}
