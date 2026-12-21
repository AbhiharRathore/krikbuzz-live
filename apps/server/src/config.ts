import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  ADMIN_EMAIL: z.string().toLowerCase().pipe(z.email()),
  ADMIN_PASSWORD: z.string().min(8),
  // Up to 3 s, because the contract promises a ball at least every 3 seconds.
  SIM_INTERVAL_MS: z.coerce.number().int().min(500).max(3000).default(2500),
});

export interface Config {
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  adminEmail: string;
  adminPassword: string;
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
    simIntervalMs: e.SIM_INTERVAL_MS,
  };
}

/** Reads .env from the repo root if there is one; real environment variables win over it. */
export function loadConfig(): Config {
  const envFile = fileURLToPath(new URL('../../../.env', import.meta.url));
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  return parseConfig(process.env);
}
