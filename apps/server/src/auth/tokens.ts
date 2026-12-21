import jwt from 'jsonwebtoken';
import { z } from 'zod';

export type Role = 'fan' | 'admin';

/** What a token proves about the caller. */
export interface AuthUser {
  id: number;
  role: Role;
}

const payloadSchema = z.object({
  sub: z.coerce.number().int().positive(),
  role: z.enum(['fan', 'admin']),
});

export function signToken(user: AuthUser, secret: string): string {
  return jwt.sign({ role: user.role }, secret, {
    algorithm: 'HS256',
    subject: String(user.id),
    expiresIn: '7d',
  });
}

/** Returns null for any token we did not sign, or that has expired. */
export function verifyToken(token: string, secret: string): AuthUser | null {
  try {
    // Naming the algorithm stops a caller from choosing a weaker one, such as "none".
    const { sub, role } = payloadSchema.parse(jwt.verify(token, secret, { algorithms: ['HS256'] }));
    return { id: sub, role };
  } catch {
    return null;
  }
}
