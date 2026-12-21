import request from 'supertest';
import { expect, it } from 'vitest';
import { app } from '../src/app';

it('GET /api/health returns 200 with exactly {"status":"ok"}', async () => {
  const res = await request(app).get('/api/health');

  expect(res.status).toBe(200);
  expect(res.headers['content-type']).toMatch(/^application\/json/);
  expect(res.body).toStrictEqual({ status: 'ok' });
});
