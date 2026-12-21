import type pg from 'pg';
import { hashPassword } from '../auth/passwords';
import type { Config } from '../config';
import { TEAMS } from '../simulator/roster';

/** Safe to run on every deploy: it never resets a match that is in progress. */
export async function seed(
  pool: pg.Pool,
  { adminEmail, adminPassword }: Pick<Config, 'adminEmail' | 'adminPassword'>,
): Promise<void> {
  await pool.query(
    `INSERT INTO matches (id, title, team_a, team_b)
     VALUES ('demo', $1, $2, $3)
     ON CONFLICT (id) DO NOTHING`,
    [`${TEAMS.a.name} v ${TEAMS.b.name}`, TEAMS.a.name, TEAMS.b.name],
  );
  // The environment decides the admin password. If a fan already signed up with this email,
  // replacing their password stops them from becoming an admin.
  await pool.query(
    `INSERT INTO users (email, password_hash, name, role)
     VALUES ($1, $2, 'Admin', 'admin')
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'admin'`,
    [adminEmail, await hashPassword(adminPassword)],
  );
}
