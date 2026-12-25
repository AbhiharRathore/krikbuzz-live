import type { Express } from 'express';
import jwt from 'jsonwebtoken';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { migrate } from '../src/db/migrate';
import { seed } from '../src/db/seed';
import { RingBuffer } from '../src/realtime/ringBuffer';
import { createTestDb, noBus } from './testDb';

const SECRET = 'test-secret-that-is-32-characters';
const asha = { email: 'asha@example.com', password: 'secret-pass', name: 'Asha' };
const admin = { adminEmail: 'admin@example.com', adminPassword: 'admin-pass', demoFan: null };

let app: Express;
let pool: pg.Pool;
let drop: () => Promise<void>;

beforeAll(async () => {
  ({ pool, drop } = await createTestDb());
  await migrate(pool);
  app = createApp({ pool, jwtSecret: SECRET, ring: new RingBuffer(), bus: noBus });
});
afterAll(() => drop());
beforeEach(async () => {
  await pool.query('TRUNCATE users, matches CASCADE');
  await seed(pool, admin);
});

const signup = (body: object) => request(app).post('/api/auth/signup').send(body);
const login = (body: object) => request(app).post('/api/auth/login').send(body);
const simulate = (authorization?: string, matchId = 'demo') => {
  const req = request(app).post(`/api/matches/${matchId}/simulate`).send({});
  return authorization ? req.set('Authorization', authorization) : req;
};
const errorBody = (error: string) => ({ error, message: expect.any(String) });

describe('POST /api/auth/signup', () => {
  it('returns 201 with a token and the user, and nothing about the password', async () => {
    const res = await signup(asha);
    expect(res.status).toBe(201);
    expect(res.body).toStrictEqual({
      token: expect.any(String),
      user: { id: expect.any(Number), email: asha.email, name: 'Asha', role: 'fan' },
    });
  });

  it('ignores a role field, so nobody can make themselves an admin', async () => {
    const res = await signup({ ...asha, role: 'admin' });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('fan');
    expect((await simulate(`Bearer ${res.body.token}`)).status).toBe(403);
  });

  it('returns 409 for a taken email, whatever its capital letters', async () => {
    await signup(asha);
    const res = await signup({ ...asha, email: ' ASHA@Example.com ' });
    expect(res.status).toBe(409);
    expect(res.body).toEqual(errorBody('email_taken'));
  });

  it('returns 400 for an abusive name, because everybody can read it', async () => {
    const res = await request(app)
      .post('/api/auth/signup')
      .send({ ...asha, name: 'Sh1t Head' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'name_blocked', message: expect.any(String) });
    // Other mistakes in the form still come first, and the email is still free.
    const both = { ...asha, name: 'fuck', password: '1' };
    expect((await request(app).post('/api/auth/signup').send(both)).body.error).toBe(
      'invalid_request',
    );
    expect((await request(app).post('/api/auth/signup').send(asha)).status).toBe(201);
  });

  it('creates one account when the same email signs up twice at once', async () => {
    const results = await Promise.all([signup(asha), signup(asha)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it.each([
    ['no email', { ...asha, email: undefined }],
    ['a bad email', { ...asha, email: 'not-an-email' }],
    ['no password', { ...asha, password: undefined }],
    ['a password under 6 characters', { ...asha, password: '12345' }],
    ['a password over 72 bytes', { ...asha, password: 'é'.repeat(37) }],
    ['a blank name', { ...asha, name: '   ' }],
    ['a name that nobody can see', { ...asha, name: '\u200b\u2060\u202e' }],
    ['a name with a control character', { ...asha, name: 'A\u0000B' }],
    ['a password that is not text', { ...asha, password: 12345678 }],
  ])('returns 400 for %s', async (_name, body) => {
    const res = await signup(body);
    expect(res.status).toBe(400);
    expect(res.body).toEqual(errorBody('invalid_request'));
  });

  it('returns 400 in our error format for broken JSON and for no body', async () => {
    const broken = await request(app)
      .post('/api/auth/signup')
      .set('Content-Type', 'application/json')
      .send('{"email":');
    expect(broken.status).toBe(400);
    expect(broken.body).toEqual(errorBody('invalid_request'));
    expect((await request(app).post('/api/auth/signup')).status).toBe(400);
  });
});

describe('POST /api/auth/login', () => {
  it('returns 200 with a token and the same user', async () => {
    const { user } = (await signup(asha)).body;
    const res = await login({ email: 'Asha@Example.com', password: asha.password });
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ token: expect.any(String), user });
  });

  it('gives the same 401 for a wrong password and an unknown email', async () => {
    await signup(asha);
    const wrong = await login({ ...asha, password: 'wrong-pass' });
    const unknown = await login({ ...asha, email: 'nobody@example.com' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(errorBody('bad_credentials'));
    expect(unknown.body).toEqual(wrong.body);
  });

  it('returns 400 when a field is missing, or has a character that cannot be stored', async () => {
    const strange = await login({ email: 'a\u0000b@example.com', password: 'secret-pass' });
    expect(strange.status).toBe(400);
    expect(strange.body).toEqual(errorBody('invalid_request'));
    const res = await login({ email: asha.email });
    expect(res.status).toBe(400);
    expect(res.body).toEqual(errorBody('invalid_request'));
  });
});

describe('roles, on POST /simulate', () => {
  const sign = (payload: object, secret = SECRET, options: jwt.SignOptions = {}) =>
    `Bearer ${jwt.sign(payload, secret, { subject: '1', expiresIn: '7d', ...options })}`;

  it('returns 401 without a token', async () => {
    const res = await simulate();
    expect(res.status).toBe(401);
    expect(res.body).toEqual(errorBody('unauthorized'));
  });

  it.each([
    ['nonsense', 'Bearer nonsense'],
    ['another scheme', 'Basic abc'],
    ['signed with another secret', sign({ role: 'admin' }, 'x'.repeat(32))],
    ['expired', sign({ role: 'admin' }, SECRET, { expiresIn: -1 })],
    ['signed with another algorithm', sign({ role: 'admin' }, SECRET, { algorithm: 'HS512' })],
    ['unsigned', sign({ role: 'admin' }, '', { algorithm: 'none' })],
    ['without a role', sign({})],
  ])('returns 401 for a token that is %s', async (_name, header) => {
    const res = await simulate(header);
    expect(res.status).toBe(401);
    expect(res.body).toEqual(errorBody('unauthorized'));
  });

  it('returns 403 for a fan', async () => {
    const { token } = (await signup(asha)).body;
    const res = await simulate(`Bearer ${token}`);
    expect(res.status).toBe(403);
    expect(res.body).toEqual(errorBody('forbidden'));
  });

  it('lets the seeded admin bowl a ball', async () => {
    const { token, user } = (await login({ email: admin.adminEmail, password: 'admin-pass' })).body;
    expect(user.role).toBe('admin');
    const res = await simulate(`Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.ball.seq).toBe(1);
  });

  it('checks the login, then the role, then the match, then the body', async () => {
    const fan = `Bearer ${(await signup(asha)).body.token}`;
    const boss = sign({ role: 'admin' });
    const send = (matchId: string, body: string, authorization?: string) => {
      const req = request(app)
        .post(`/api/matches/${matchId}/simulate`)
        .set('Content-Type', 'application/json');
      return (authorization ? req.set('Authorization', authorization) : req).send(body);
    };
    // Everything is wrong at first; each step then fixes one thing.
    expect((await send('none', '{broken')).status).toBe(401);
    expect((await send('none', '{broken', fan)).status).toBe(403);
    const unknown = await send('none', '{broken', boss);
    expect(unknown.status).toBe(404);
    expect(unknown.body).toEqual(errorBody('match_not_found'));
    const broken = await send('demo', '{broken', boss);
    expect(broken.status).toBe(400);
    expect(broken.body).toEqual(errorBody('invalid_request'));
  });

  it('issues tokens that last 7 days', async () => {
    const { token } = (await signup(asha)).body;
    const { iat, exp } = jwt.decode(token) as jwt.JwtPayload;
    expect(exp! - iat!).toBe(7 * 24 * 60 * 60);
  });
});

it('unknown API paths return 404 in our error format', async () => {
  const res = await request(app).get('/api/nope');
  expect(res.status).toBe(404);
  expect(res.body).toEqual(errorBody('not_found'));
});

describe('CORS, so a web page on another address can use the API', () => {
  it.each(['/api/health', '/api/matches', '/api/nope'])('allows any origin on %s', async (url) => {
    const res = await request(app).get(url).set('Origin', 'https://example.com');
    expect(res.headers['access-control-allow-origin']).toBe('*');
  });

  it("answers the browser's preflight, allowing JSON bodies and Bearer tokens", async () => {
    const res = await request(app)
      .options('/api/matches/demo/simulate')
      .set('Origin', 'https://example.com')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('*');
    expect(res.headers['access-control-allow-methods']).toBe('GET, POST');
    expect(res.headers['access-control-allow-headers']).toBe('Authorization, Content-Type');
  });
});
