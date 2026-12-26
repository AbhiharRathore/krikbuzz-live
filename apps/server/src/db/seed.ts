import type pg from 'pg';
import { hashPassword } from '../auth/passwords';
import type { Role } from '../auth/tokens';
import type { Config } from '../config';
import { TEAMS } from '../simulator/roster';

type SeedConfig = Pick<Config, 'adminEmail' | 'adminPassword' | 'demoFan'>;

/** Safe to run on every deploy: a match in progress goes on, with the team names of today. */
export async function seed(pool: pg.Pool, config: SeedConfig): Promise<void> {
  await pool.query(
    `INSERT INTO matches (id, title, team_a, team_b)
     VALUES ('demo', $1, $2, $3)
     ON CONFLICT (id) DO UPDATE
       SET title = EXCLUDED.title, team_a = EXCLUDED.team_a, team_b = EXCLUDED.team_b`,
    [`${TEAMS.a.name} v ${TEAMS.b.name}`, TEAMS.a.name, TEAMS.b.name],
  );
  await setAccount(pool, config.adminEmail, config.adminPassword, 'Admin', 'admin');
  if (config.demoFan) {
    await setAccount(pool, config.demoFan.email, config.demoFan.password, 'Demo Fan', 'fan');
  }
}

/**
 * The environment decides these accounts' passwords and roles. If somebody already signed up
 * with the admin email, replacing their password stops them from becoming an admin.
 */
async function setAccount(
  pool: pg.Pool,
  email: string,
  password: string,
  name: string,
  role: Role,
): Promise<void> {
  await pool.query(
    `INSERT INTO users (email, password_hash, name, role)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (email) DO UPDATE
       SET password_hash = EXCLUDED.password_hash, role = EXCLUDED.role`,
    [email, await hashPassword(password), name, role],
  );
}
