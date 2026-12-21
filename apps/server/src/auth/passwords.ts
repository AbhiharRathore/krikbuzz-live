import { compare, hash } from 'bcryptjs';

const COST = 10;
const dummyHash = hash('no user has this password', COST);

export function hashPassword(password: string): Promise<string> {
  return hash(password, COST);
}

/**
 * Pass undefined when the email is unknown. It still does a full bcrypt comparison, so the
 * response time does not reveal which emails have accounts.
 */
export async function checkPassword(password: string, storedHash?: string): Promise<boolean> {
  const matches = await compare(password, storedHash ?? (await dummyHash));
  return matches && storedHash !== undefined;
}
