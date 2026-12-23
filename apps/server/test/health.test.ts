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
