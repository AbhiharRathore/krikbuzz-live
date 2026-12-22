import { expect, it } from 'vitest';
import { parseConfig } from '../src/config';

const env = {
  DATABASE_URL: 'postgres://user:pass@localhost:5432/db',
  JWT_SECRET: 'x'.repeat(32),
  ADMIN_EMAIL: 'Admin@Example.com',
  ADMIN_PASSWORD: 'long-enough',
};

it('reads the environment, lower-cases the admin email and defaults the port', () => {
  expect(parseConfig(env)).toEqual({
    port: 3000,
    databaseUrl: env.DATABASE_URL,
    jwtSecret: env.JWT_SECRET,
    adminEmail: 'admin@example.com',
    adminPassword: 'long-enough',
    demoFan: null,
    simIntervalMs: 2500,
  });
  expect(parseConfig({ ...env, PORT: '8080' }).port).toBe(8080);
});

it.each(['DATABASE_URL', 'JWT_SECRET', 'ADMIN_EMAIL', 'ADMIN_PASSWORD'])(
  'names %s when it is blank',
  (name) => {
    expect(() => parseConfig({ ...env, [name]: '' })).toThrow(name);
  },
);

it('reads the demo fan when both variables are set', () => {
  const fan = { DEMO_FAN_EMAIL: 'Fan@Example.com', DEMO_FAN_PASSWORD: 'fan-password' };
  expect(parseConfig({ ...env, ...fan }).demoFan).toEqual({
    email: 'fan@example.com',
    password: 'fan-password',
  });
});

it.each([
  { DEMO_FAN_EMAIL: 'fan@example.com' },
  { DEMO_FAN_PASSWORD: 'fan-password' },
  // The same address would turn the admin into a fan.
  { DEMO_FAN_EMAIL: 'ADMIN@example.com', DEMO_FAN_PASSWORD: 'fan-password' },
])('rejects half a demo fan, or one with the admin email: %j', (fan) => {
  expect(() => parseConfig({ ...env, ...fan })).toThrow('DEMO_FAN_EMAIL');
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

it('rejects a JWT secret short enough to guess', () => {
  expect(() => parseConfig({ ...env, JWT_SECRET: 'x'.repeat(31) })).toThrow('JWT_SECRET');
});

it.each(['499', '3001', 'fast'])('rejects a simulator interval of %s', (value) => {
  expect(() => parseConfig({ ...env, SIM_INTERVAL_MS: value })).toThrow('SIM_INTERVAL_MS');
});
