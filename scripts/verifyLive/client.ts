import { setTimeout as sleep } from 'node:timers/promises';
import WebSocket from 'ws';
import { z } from 'zod';

// Talks to a server like somebody who has only read the contract. Nothing in here comes from the
// code of the server or the page: a mistake there must not be repeated here.

const TIMEOUT_MS = 15_000;

export const REFUSAL = z.object({ error: z.string().min(1), message: z.string().min(1) });
export const BALL = z.object({
  type: z.literal('ball'),
  seq: z.number().int().positive(),
  innings: z.number().int(),
  over: z.number().int(),
});
export type Ball = z.infer<typeof BALL>;
const CLOSING = z.object({ code: z.number().int(), message: z.string().min(1) });

export interface Answer {
  status: number;
  headers: Headers;
  text: string;
}

interface Request {
  token?: string;
  /** An object is sent as JSON, a text as it is. */
  body?: object | string;
  /** By default a GET, or a POST if there is something to send. */
  method?: string;
}

export type Client = ReturnType<typeof createClient>;

/** `url`: the website, without a slash at the end. */
export function createClient(url: string) {
  async function ask(path: string, { token, body, method }: Request = {}): Promise<Answer> {
    const headers = new Headers({ Origin: 'https://example.com' });
    if (token !== undefined) headers.set('Authorization', `Bearer ${token}`);
    if (body !== undefined) headers.set('Content-Type', 'application/json');
    const res = await fetch(`${url}/api/${path}`, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers,
      body: typeof body === 'object' ? JSON.stringify(body) : body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { status: res.status, headers: res.headers, text: await res.text() };
  }

  /** Without `since`, the server sends only new balls. */
  function listen(query: string): Listener {
    return new Listener(`${url.replace(/^http/, 'ws')}/ws?${query}`);
  }

  return { ask, listen };
}

/** Checks the status and the body, and returns the body. */
export function expectAnswer<T>(answer: Answer, status: number, shape: z.ZodType<T>): T {
  const got = `${answer.status} ${answer.text.slice(0, 160)}`;
  if (answer.status !== status) throw new Error(`expected ${status}, got ${got}`);
  let body: unknown;
  try {
    body = JSON.parse(answer.text);
  } catch {
    throw new Error(`expected JSON, got ${got}`);
  }
  const parsed = shape.safeParse(body);
  if (parsed.success) return parsed.data;
  const { path, message } = parsed.error.issues[0]!;
  throw new Error(`${path.join('.') || 'body'}: ${message}, got ${got}`);
}

/** The server must say no with this status and, if the contract has one, this code. */
export function expectRefusal(answer: Answer, status: number, code?: string): void {
  const { error } = expectAnswer(answer, status, REFUSAL);
  if (code && error !== code) throw new Error(`expected the code "${code}", got "${error}"`);
}

/** The balls must go on from `since` one by one: none is missing, repeated or out of order. */
export function expectNoGap(balls: Ball[], since: number): void {
  balls.forEach(({ seq }, i) => {
    const expected = since + 1 + i;
    if (seq !== expected) throw new Error(`expected ball ${expected}, got ${seq}`);
  });
}

/** One WebSocket connection, and everything that has arrived on it. */
export class Listener {
  readonly balls: Ball[] = [];
  /** The code in the server's last message, before it closes. */
  private announced: number | null = null;
  /** Why this connection is useless. */
  private problem: string | null = null;
  private closeCode: number | null = null;
  private readonly socket: WebSocket;

  constructor(address: string) {
    this.socket = new WebSocket(address);
    this.socket.on('message', (data) => {
      try {
        const message = JSON.parse(String(data)) as { type?: unknown };
        if (message.type === 'ball') this.balls.push(BALL.parse(message));
        if (message.type === 'closing') this.announced = CLOSING.parse(message).code;
      } catch {
        this.problem ??= `not a message from the contract: ${String(data).slice(0, 160)}`;
      }
    });
    this.socket.on('close', (code) => (this.closeCode = code));
    this.socket.on('error', (err) => (this.problem ??= err.message));
  }

  /** Waits for this many balls. */
  async receive(count: number): Promise<Ball[]> {
    await this.until(() => this.balls.length >= count || this.closeCode !== null);
    if (this.balls.length >= count) return this.balls;
    throw new Error(`closed with ${this.closeCode} after ${this.balls.length} balls`);
  }

  /**
   * How the server closed this connection. Some proxies keep the code to themselves (1006 means
   * "no code"). Then the message that came before it counts, and `lost` is true.
   */
  async closed(): Promise<{ code: number; lost: boolean }> {
    await this.until(() => this.closeCode !== null || this.announced !== null);
    for (let i = 0; i < 50 && this.closeCode === null; i++) await sleep(20);
    const lost = this.announced !== null && (this.closeCode ?? 1006) === 1006;
    return { code: lost ? this.announced! : this.closeCode!, lost };
  }

  /** Goes away without a word, like a phone in a tunnel. */
  drop(): void {
    this.socket.terminate();
  }

  private async until(isDone: () => boolean): Promise<void> {
    const end = Date.now() + TIMEOUT_MS;
    while (!isDone()) {
      if (this.problem) throw new Error(this.problem);
      if (Date.now() > end) throw new Error(`nothing after ${TIMEOUT_MS / 1000} s`);
      await sleep(20);
    }
    if (this.problem) throw new Error(this.problem);
  }
}
