import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { LlmConfig } from './ai/llm';
import type { PushKeys } from './push/sender';

const email = z.string().toLowerCase().pipe(z.email());
const hourly = (most: number) => z.coerce.number().int().min(0).default(most);

const vapidKey = (length: number) =>
  z
    .string()
    .length(length)
    .regex(/^[\w-]+$/)
    .optional();

const envSchema = z
  .object({
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().min(1),
    JWT_SECRET: z.string().min(32),
    ADMIN_EMAIL: email,
    ADMIN_PASSWORD: z.string().min(8),
    DEMO_FAN_EMAIL: email.optional(),
    DEMO_FAN_PASSWORD: z.string().min(8).optional(),
    LLM_BASE_URL: z.url({ protocol: /^https?$/ }).optional(),
    // Only what fits in a header. Otherwise the error message of fetch would show the key.
    LLM_API_KEY: z
      .string()
      .regex(/^[\x21-\x7e]+$/)
      .optional(),
    LLM_MODEL: z.string().optional(),
    LLM_HOURLY_ASK: hourly(60),
    LLM_HOURLY_MODERATION: hourly(0), // off: the provider may keep what fans write (A55)
    LLM_HOURLY_COMMENTARY: hourly(10),
    LLM_HOURLY_SUMMARY: hourly(6),
    VAPID_PUBLIC_KEY: vapidKey(87),
    VAPID_PRIVATE_KEY: vapidKey(43),
  })
  .refine((e) => !e.DEMO_FAN_EMAIL === !e.DEMO_FAN_PASSWORD, {
    path: ['DEMO_FAN_EMAIL'],
    message: 'must be set together with DEMO_FAN_PASSWORD',
  })
  .refine((e) => e.DEMO_FAN_EMAIL !== e.ADMIN_EMAIL, {
    path: ['DEMO_FAN_EMAIL'],
    message: 'must be different from ADMIN_EMAIL',
  })
  .refine((e) => !e.VAPID_PUBLIC_KEY === !e.VAPID_PRIVATE_KEY, {
    path: ['VAPID_PUBLIC_KEY'],
    message: 'must be set together with VAPID_PRIVATE_KEY',
  })
  .refine((e) => !e.LLM_API_KEY || e.LLM_BASE_URL, {
    path: ['LLM_BASE_URL'],
    message: 'must be set together with LLM_API_KEY',
  })
  .refine((e) => !e.LLM_API_KEY || e.LLM_MODEL, {
    path: ['LLM_MODEL'],
    message: 'must be set together with LLM_API_KEY',
  });

export interface Config {
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  adminEmail: string;
  adminPassword: string;
  /** The public test login. Null when it is not configured. */
  demoFan: { email: string; password: string } | null;
  /** The AI provider. Null without a key, and then everything works without AI. */
  llm: LlmConfig | null;
  /** For wicket alerts. Null without the keys, and then there is no button for them. */
  push: PushKeys | null;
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
    llm:
      e.LLM_API_KEY && e.LLM_BASE_URL && e.LLM_MODEL
        ? {
            baseUrl: e.LLM_BASE_URL,
            apiKey: e.LLM_API_KEY,
            model: e.LLM_MODEL,
            hourly: {
              ask: e.LLM_HOURLY_ASK,
              moderation: e.LLM_HOURLY_MODERATION,
              commentary: e.LLM_HOURLY_COMMENTARY,
              summary: e.LLM_HOURLY_SUMMARY,
            },
          }
        : null,
    push:
      e.VAPID_PUBLIC_KEY && e.VAPID_PRIVATE_KEY
        ? { publicKey: e.VAPID_PUBLIC_KEY, privateKey: e.VAPID_PRIVATE_KEY }
        : null,
  };
}

/** Reads .env from the repo root if there is one; real environment variables win over it. */
export function loadConfig(): Config {
  const envFile = fileURLToPath(new URL('../../../.env', import.meta.url));
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  return parseConfig(process.env);
}
