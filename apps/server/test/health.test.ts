import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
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

it('serves the website, and never instead of an API error', async () => {
  const webDir = await mkdtemp(path.join(tmpdir(), 'krikbuzz-web-'));
  await mkdir(path.join(webDir, 'assets'));
  await writeFile(path.join(webDir, 'index.html'), '<h1>Krikbuzz Live</h1>');
  await writeFile(path.join(webDir, 'assets', 'app-1a2b.js'), 'let a;');
  const pool = createPool('postgres://nobody@localhost:1/none'); // never connects
  const app = createApp({ pool, jwtSecret: 'x', ring: new RingBuffer(), bus: noBus, webDir });

  const page = await request(app).get('/');
  expect(page.status).toBe(200);
  expect(page.text).toBe('<h1>Krikbuzz Live</h1>');
  expect(page.headers['cache-control']).toBe('no-cache'); // so a deploy is seen at once
  // The name of a script changes with its content, so browsers may keep it for ever.
  const script = await request(app).get('/assets/app-1a2b.js');
  expect(script.headers['cache-control']).toBe('public, max-age=31536000, immutable');

  const unknown = await request(app).get('/api/nothing');
  expect(unknown.status).toBe(404);
  expect(unknown.body).toEqual({ error: 'not_found', message: expect.any(String) });
  expect((await request(app).get('/api/health')).body).toEqual({ status: 'ok' });
  await rm(webDir, { recursive: true });
});
