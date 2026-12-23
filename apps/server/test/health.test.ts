import request from 'supertest';
import { expect, it } from 'vitest';
import { createApp } from '../src/app';
import { createPool } from '../src/db/pool';
import { RingBuffer } from '../src/realtime/ringBuffer';
import { noBus } from './testDb';

it('GET /api/health returns 200 with exactly {"status":"ok"}, without needing the database', async () => {
  const pool = createPool('postgres://nobody@localhost:1/none'); // never connects
  const res = await request(
    createApp({ pool, jwtSecret: 'unused', ring: new RingBuffer(), bus: noBus }),
  ).get('/api/health');

  expect(res.status).toBe(200);
  expect(res.headers['content-type']).toMatch(/^application\/json/);
  expect(res.body).toStrictEqual({ status: 'ok' });
});

it('GET /api/time returns the clock that also makes serverTs', async () => {
  const pool = createPool('postgres://nobody@localhost:1/none'); // never connects
  const app = createApp({ pool, jwtSecret: 'unused', ring: new RingBuffer(), bus: noBus });
  const before = Date.now();
  const res = await request(app).get('/api/time');
  expect(res.status).toBe(200);
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.body).toStrictEqual({ now: expect.any(Number) });
  expect(res.body.now).toBeGreaterThanOrEqual(before);
  expect(res.body.now).toBeLessThanOrEqual(Date.now());
});
