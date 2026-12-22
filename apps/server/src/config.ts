import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const email = z.string().toLowerCase().pipe(z.email());

const envSchema = z
  .object({
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().min(1),
    JWT_SECRET: z.string().min(32),
    ADMIN_EMAIL: email,
    ADMIN_PASSWORD: z.string().min(8),
    DEMO_FAN_EMAIL: email.optional(),
    DEMO_FAN_PASSWORD: z.string().min(8).optional(),
    // Up to 3 s, because the contract promises a ball at least every 3 seconds.
    SIM_INTERVAL_MS: z.coerce.number().int().min(500).max(3000).default(2500),
  })
  .refine((e) => !e.DEMO_FAN_EMAIL === !e.DEMO_FAN_PASSWORD, {
    path: ['DEMO_FAN_EMAIL'],
    message: 'must be set together with DEMO_FAN_PASSWORD',
  })
  .refine((e) => e.DEMO_FAN_EMAIL !== e.ADMIN_EMAIL, {
    path: ['DEMO_FAN_EMAIL'],
    message: 'must be different from ADMIN_EMAIL',
  });

export interface Config {
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  adminEmail: string;
  adminPassword: string;
  /** The public test login. Null when it is not configured. */
  demoFan: { email: string; password: string } | null;
  simIntervalMs: number;
}

export function parseConfig(env: NodeJS.ProcessEnv): Config {
  // A blank line such as "PORT=" in .env means "not set".
  const filled = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));
  const result = envSchema.safeParse(filled);
  if (!result.success) {
    // Names and reasons only: never print the values, they can be secrets.
    const problems = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment variables:\n${problems.join('\n')}`);
  }
  const e = result.data;
  return {
    port: e.PORT,
    databaseUrl: e.DATABASE_URL,
    jwtSecret: e.JWT_SECRET,
    adminEmail: e.ADMIN_EMAIL,
    adminPassword: e.ADMIN_PASSWORD,
    demoFan:
      e.DEMO_FAN_EMAIL && e.DEMO_FAN_PASSWORD
        ? { email: e.DEMO_FAN_EMAIL, password: e.DEMO_FAN_PASSWORD }
        : null,
    simIntervalMs: e.SIM_INTERVAL_MS,
  };
}

/** Reads .env from the repo root if there is one; real environment variables win over it. */
export function loadConfig(): Config {
  const envFile = fileURLToPath(new URL('../../../.env', import.meta.url));
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  return parseConfig(process.env);
}
