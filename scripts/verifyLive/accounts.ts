import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { expectAnswer, expectRefusal } from './client';
import type { Run } from './verify';

const USER = z.object({
  id: z.number().int(),
  email: z.string(),
  name: z.string().min(1),
  role: z.string(),
});
export const SESSION = z.object({ token: z.string().min(1), user: USER });

/** Makes the fan for this run, who then does all the other checks. */
export async function checkAccounts(run: Run): Promise<void> {
  const { ask, check, refuseAll } = run;
  const fan = {
    email: `check-${randomUUID()}@example.com`,
    password: 'check-live-1',
    name: 'Live check',
  };
  const signUp = (body: object | string) => ask('auth/signup', { body });
  const row = 'POST /api/auth/signup';
  await check(row, 'makes a fan, also if the form asks for an admin', async () => {
    const session = expectAnswer(await signUp({ ...fan, role: 'admin' }), 201, SESSION);
    run.token = session.token;
    run.userId = session.user.id;
    const { email, name, role } = session.user;
    if (email !== fan.email || name !== fan.name || role !== 'fan') {
      throw new Error(`the account is ${JSON.stringify(session.user)}`);
    }
  });
  await check(row, 'refuses a wrong form: 400', async () => {
    const { email, password, name } = fan;
    const forms = {
      'no email': () => signUp({ password, name }),
      'no password': () => signUp({ email, name }),
      'no name': () => signUp({ email, password }),
      'not an email': () => signUp({ email: 'asha', password, name }),
      'a short password': () => signUp({ email, password: '12345', name }),
      'broken JSON': () => signUp('{"email":'),
    };
    await refuseAll(forms, 400);
  });
  await check(row, 'refuses an email that is taken: 409', async () => {
    const email = fan.email.toUpperCase();
    await refuseAll({ 'the same email in capitals': () => signUp({ ...fan, email }) }, 409);
  });

  const logIn = (email: string, password: string) =>
    ask('auth/login', { body: { email, password } });
  await check('POST /api/auth/login', 'lets the new fan in', async () => {
    const session = expectAnswer(await logIn(fan.email, fan.password), 200, SESSION);
    // If only the answer of the sign-up was wrong, the other checks can still go on.
    run.token ||= session.token;
    run.userId ||= session.user.id;
    if (session.user.id !== run.userId) {
      throw new Error(`it is user ${session.user.id}, not ${run.userId}`);
    }
  });
  await check('POST /api/auth/login', 'never says whether an email exists: 401', async () => {
    const wrong = await logIn(fan.email, 'wrong-password');
    const unknown = await logIn(`nobody-${fan.email}`, fan.password);
    for (const answer of [wrong, unknown]) expectRefusal(answer, 401);
    if (wrong.text !== unknown.text) throw new Error(`${wrong.text} but ${unknown.text}`);
  });
}
