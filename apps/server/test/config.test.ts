import { describe, expect, it } from 'vitest';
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
    llm: null,
    push: null,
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

describe('the keys for wicket alerts', () => {
  const keys = { VAPID_PUBLIC_KEY: 'B'.repeat(87), VAPID_PRIVATE_KEY: 'x'.repeat(43) };

  it('are a pair', () => {
    const push = { publicKey: 'B'.repeat(87), privateKey: 'x'.repeat(43) };
    expect(parseConfig({ ...env, ...keys }).push).toEqual(push);
    expect(() => parseConfig({ ...env, ...keys, VAPID_PUBLIC_KEY: '' })).toThrow('VAPID_');
    expect(() => parseConfig({ ...env, ...keys, VAPID_PRIVATE_KEY: '' })).toThrow('VAPID_');
  });

  it('have the right length, so that they are not mixed up, and are never printed', () => {
    const mixedUp = {
      VAPID_PUBLIC_KEY: keys.VAPID_PRIVATE_KEY,
      VAPID_PRIVATE_KEY: keys.VAPID_PUBLIC_KEY,
    };
    const parse = () => parseConfig({ ...env, ...mixedUp });
    expect(parse).toThrow('VAPID_PRIVATE_KEY');
    expect(parse).not.toThrow('xxxx');
  });
});

describe('the AI', () => {
  const llm = {
    LLM_BASE_URL: 'https://ai.example.com/v1',
    LLM_API_KEY: 'some-key',
    LLM_MODEL: 'some-model',
  };

  it('has an address, a key, a model and hourly budgets', () => {
    const budgets = {
      ...{ LLM_HOURLY_ASK: '3', LLM_HOURLY_MODERATION: '0' },
      ...{ LLM_HOURLY_COMMENTARY: '1', LLM_HOURLY_SUMMARY: '2' },
    };
    expect(parseConfig({ ...env, ...llm, ...budgets }).llm).toEqual({
      ...{ baseUrl: 'https://ai.example.com/v1', apiKey: 'some-key', model: 'some-model' },
      hourly: { ask: 3, moderation: 0, commentary: 1, summary: 2 },
    });
  });

  it('has small budgets if none are set, and never gets the chat of the fans by accident', () => {
    const { hourly } = parseConfig({ ...env, ...llm }).llm!;
    expect(hourly).toEqual({ ask: 60, moderation: 0, commentary: 10, summary: 6 });
  });

  it('is off without a key, whatever else is set', () => {
    expect(parseConfig({ ...env, ...llm, LLM_API_KEY: '' }).llm).toBeNull();
  });

  it.each(['LLM_BASE_URL', 'LLM_MODEL'])('needs %s if there is a key', (name) => {
    expect(() => parseConfig({ ...env, ...llm, [name]: '' })).toThrow(name);
  });

  it.each([
    ['LLM_BASE_URL', 'ai.example.com'],
    ['LLM_HOURLY_ASK', '-1'],
    ['LLM_HOURLY_MODERATION', 'many'],
    // fetch would print such a key in its error message.
    ['LLM_API_KEY', 'some\nkey'],
  ])('rejects %s=%j', (name, value) => {
    expect(() => parseConfig({ ...env, ...llm, [name]: value })).toThrow(name);
  });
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
