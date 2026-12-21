import { expect, it } from 'vitest';
import { parseConfig } from '../src/config';

const env = {
  DATABASE_URL: 'postgres://user:pass@localhost:5432/db',
  ADMIN_EMAIL: 'Admin@Example.com',
  ADMIN_PASSWORD: 'long-enough',
};

it('reads the environment, lower-cases the admin email and defaults the port', () => {
  expect(parseConfig(env)).toEqual({
    port: 3000,
    databaseUrl: env.DATABASE_URL,
    adminEmail: 'admin@example.com',
    adminPassword: 'long-enough',
  });
  expect(parseConfig({ ...env, PORT: '8080' }).port).toBe(8080);
});

it.each(['DATABASE_URL', 'ADMIN_EMAIL', 'ADMIN_PASSWORD'])('names %s when it is blank', (name) => {
  expect(() => parseConfig({ ...env, [name]: '' })).toThrow(name);
});

it('never prints a rejected password', () => {
  let message = '';
  try {
    parseConfig({ ...env, ADMIN_PASSWORD: 'short' });
  } catch (err) {
    message = String(err);
  }
  expect(message).toContain('ADMIN_PASSWORD');
  expect(message).not.toContain('short');
});
