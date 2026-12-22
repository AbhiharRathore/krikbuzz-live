import { compare, hash } from 'bcrypt';

const COST = 10;

let lastJob: Promise<unknown> = Promise.resolve();

/**
 * Runs `job` once every earlier job has finished. Hashing uses a lot of CPU, so on a small
 * server many logins at once would otherwise delay the next ball.
 */
export function oneAtATime<T>(job: () => Promise<T>): Promise<T> {
  const result = lastJob.then(job);
  lastJob = result.catch(() => undefined); // a failed job must not stop the ones after it
  return result;
}

const dummyHash = hashPassword('no user has this password');

export function hashPassword(password: string): Promise<string> {
  return oneAtATime(() => hash(password, COST));
}

/**
 * Pass undefined when the email is unknown. It still does a full bcrypt comparison, so the
 * response time does not reveal which emails have accounts.
 */
export async function checkPassword(password: string, storedHash?: string): Promise<boolean> {
  const hashToCheck = storedHash ?? (await dummyHash);
  const matches = await oneAtATime(() => compare(password, hashToCheck));
  return matches && storedHash !== undefined;
}
