import { hash } from 'bcryptjs';

const COST = 10;

export function hashPassword(password: string): Promise<string> {
  return hash(password, COST);
}
