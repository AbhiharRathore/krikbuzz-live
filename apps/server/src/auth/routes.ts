import { json, Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import type { AppDeps } from '../app';
import { isAbusive } from '../chat/moderation';
import { HttpError, parseBody } from '../errors';
import { checkPassword, hashPassword } from './passwords';
import { type Role, signToken } from './tokens';

const MAX_PASSWORD_BYTES = 72; // bcrypt ignores everything after this
const UNIQUE_VIOLATION = '23505';

const email = z.string().trim().toLowerCase();

// zod drops fields that are not listed, so a `role` in the body never gets any further.
const signupSchema = z.object({
  email: email.pipe(z.email().max(254)),
  password: z
    .string()
    .min(6)
    .refine((p) => Buffer.byteLength(p) <= MAX_PASSWORD_BYTES, 'Too long: 72 bytes at most'),
  name: z
    .string()
    .trim()
    .min(1)
    .max(50)
    .regex(/[^\p{C}\p{Z}]/u, 'There is nothing to read')
    .regex(/^\P{Cc}*$/u, 'Control characters are not allowed'),
});

const loginSchema = z.object({ email: email.min(1), password: z.string().min(1) });

interface User {
  id: number;
  email: string;
  name: string;
  role: Role;
}

export function authRoutes({ pool, jwtSecret }: AppDeps): Router {
  const router = Router();
  router.use(json());
  const session = (user: User) => ({ token: signToken(user, jwtSecret), user });

  router.post('/signup', async (req, res) => {
    const body = parseBody(signupSchema, req.body);
    if (isAbusive(body.name)) {
      throw new HttpError(400, 'name_blocked', 'Please choose another name');
    }
    const user = await createUser(pool, body.email, await hashPassword(body.password), body.name);
    res.status(201).json(session(user));
  });

  router.post('/login', async (req, res) => {
    const body = parseBody(loginSchema, req.body);
    const { rows } = await pool.query<User & { password_hash: string }>(
      'SELECT id, email, name, role, password_hash FROM users WHERE email = $1',
      [body.email],
    );
    const row = rows[0];
    const passwordOk = await checkPassword(body.password, row?.password_hash);
    if (!row || !passwordOk) {
      throw new HttpError(401, 'bad_credentials', 'Wrong email or password');
    }
    res.json(session({ id: row.id, email: row.email, name: row.name, role: row.role }));
  });

  return router;
}

async function createUser(
  pool: pg.Pool,
  userEmail: string,
  passwordHash: string,
  name: string,
): Promise<User> {
  try {
    const { rows } = await pool.query<User>(
      `INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3)
       RETURNING id, email, name, role`,
      [userEmail, passwordHash, name],
    );
    return rows[0]!; // an INSERT that did not throw always returns its row
  } catch (err) {
    // The unique constraint decides, so two signups at the same moment cannot both succeed.
    if ((err as pg.DatabaseError).code === UNIQUE_VIOLATION) {
      throw new HttpError(409, 'email_taken', 'This email already has an account');
    }
    throw err;
  }
}
