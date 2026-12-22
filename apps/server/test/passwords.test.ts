import { expect, it } from 'vitest';
import { checkPassword, hashPassword, oneAtATime } from '../src/auth/passwords';

it('accepts the right password and rejects a wrong one, or an unknown user', async () => {
  const stored = await hashPassword('secret-pass');
  expect(await checkPassword('secret-pass', stored)).toBe(true);
  expect(await checkPassword('wrong-pass', stored)).toBe(false);
  expect(await checkPassword('secret-pass', undefined)).toBe(false);
});

it('still accepts hashes made by bcryptjs, which the first accounts have', async () => {
  const stored = '$2b$10$/OxrIplL.NhmaHf51BAdnuioeCHSzkFUPP9kbYJPGUduY/e.uq3JW';
  expect(await checkPassword('secret-pass', stored)).toBe(true);
});

it('keeps the main thread free while it hashes, so balls stay on time', async () => {
  let turns = 0;
  let hashing = true;
  const countTurn = () => {
    turns++;
    if (hashing) setImmediate(countTurn);
  };
  setImmediate(countTurn);
  await hashPassword('secret-pass');
  hashing = false;
  // Hashing on the main thread leaves room for only a few turns of the event loop.
  expect(turns).toBeGreaterThan(50);
});

it('runs one job at a time, in order, and carries on after one that fails', async () => {
  const log: string[] = [];
  const job = (name: string, fails = false) =>
    oneAtATime(async () => {
      log.push(`${name} starts`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      log.push(`${name} ends`);
      if (fails) throw new Error(name);
      return name;
    });
  const results = await Promise.allSettled([job('a'), job('b', true), job('c')]);
  expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
  expect(log).toEqual(['a starts', 'a ends', 'b starts', 'b ends', 'c starts', 'c ends']);
});
