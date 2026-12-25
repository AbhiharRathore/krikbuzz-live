import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

interface LlmRequest {
  path: string;
  key: string | undefined;
  body: { model: string; messages: { role: string; content: string }[] };
}

/** What the provider does with a request. */
type Reply = (res: ServerResponse) => void;
export const says =
  (content: unknown): Reply =>
  (res) =>
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }));
export const refuses =
  (status: number): Reply =>
  (res) =>
    res.writeHead(status).end('{"error":{"message":"no"}}');
export const sends =
  (text: string): Reply =>
  (res) =>
    res.end(text);
export const hangs: Reply = () => {};
/** Starts to answer and never finishes. */
export const stallsHalfway: Reply = (res) => res.write('{"choices":[{"mess');

/** A provider of AI answers on this computer. */
export async function startFakeLlm() {
  const requests: LlmRequest[] = [];
  const fake = { requests, reply: says('ok') as Reply, config, stop };
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const key = req.headers.authorization;
      requests.push({ path: `${req.method} ${req.url}`, key, body: JSON.parse(body) });
      fake.reply(res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const baseUrl = `http://localhost:${(server.address() as AddressInfo).port}/v1`;

  function config(hourly = {}) {
    return {
      ...{ baseUrl, apiKey: 'secret-key', model: 'some-model' },
      hourly: { ask: 100, moderation: 100, commentary: 100, summary: 100, ...hourly },
    };
  }
  async function stop() {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  return fake;
}
