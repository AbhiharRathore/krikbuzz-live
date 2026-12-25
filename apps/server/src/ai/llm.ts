import type pg from 'pg';
import type { ZodType } from 'zod';
import { takeCall } from './budget';

const MINUTE = 60_000;

/**
 * What the AI is used for. After a "too many" (429) from the provider, commentary and summaries stop
 * first and longest. Questions go on, because a fan is waiting for the answer.
 */
const PURPOSES = {
  ask: { timeoutMs: 8000, pauseMs: 0 },
  moderation: { timeoutMs: 700, pauseMs: 1 * MINUTE },
  commentary: { timeoutMs: 8000, pauseMs: 10 * MINUTE },
  summary: { timeoutMs: 8000, pauseMs: 10 * MINUTE },
};
export type Purpose = keyof typeof PURPOSES;

export interface LlmConfig {
  /** Any provider with an API like OpenAI's. */
  baseUrl: string;
  apiKey: string;
  model: string;
  /** The most calls in an hour, for each purpose. */
  hourly: Record<Purpose, number>;
}

/**
 * Asks the AI once. The answer is null if there is none, whatever the reason. It never throws, so
 * whoever calls it needs exactly one other way to go on.
 */
export type Llm = (purpose: Purpose, instructions: string, input: string) => Promise<string | null>;

export function createLlm(pool: pg.Pool, config: LlmConfig): Llm {
  const address = `${config.baseUrl.replace(/\/$/, '')}/chat/completions`;
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${config.apiKey}`,
  };
  let tooManyAt = -Infinity;

  return async (purpose, instructions, input) => {
    const { timeoutMs, pauseMs } = PURPOSES[purpose];
    if (Date.now() - tooManyAt < pauseMs) return null;
    try {
      if (!(await takeCall(pool, purpose, config.hourly[purpose]))) return null;
      const res = await fetch(address, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: config.model,
          messages: [
            { role: 'system', content: instructions },
            { role: 'user', content: input },
          ],
        }),
        signal: AbortSignal.timeout(timeoutMs), // also while the answer is being read
      });
      if (res.status === 429) tooManyAt = Date.now();
      if (!res.ok) throw new Error(`status ${res.status}`);
      return readText((await res.json()) as LlmAnswer);
    } catch (err) {
      // Never the input or the provider's own words: they could have private things in them.
      console.error(`LLM ${purpose}:`, err instanceof Error ? err.message : err);
      return null;
    }
  };
}

/** Reads the JSON in an answer. Some models put a frame or a few words around it. */
export function readJson<T>(answer: string, shape: ZodType<T>): T {
  const json = answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1);
  try {
    return shape.parse(JSON.parse(json));
  } catch {
    throw new Error('the answer is not the JSON we asked for'); // never the answer itself
  }
}

interface LlmAnswer {
  choices?: { message?: { content?: unknown } }[];
}

function readText(body: LlmAnswer): string {
  const text = body.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw new Error('no text in the answer');
  return text.trim();
}
