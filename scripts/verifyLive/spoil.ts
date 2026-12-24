import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import WebSocket, { WebSocketServer } from 'ws';

/** An answer of the real server on its way to the client. A fault changes it. */
export interface Passing {
  method: string;
  /** With the question mark and what follows. */
  path: string;
  sent: string;
  status: number;
  headers: Record<string, string>;
  // The faults put anything at all in here.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

export interface Fault {
  http?(answer: Passing): void;
  /** What the client gets instead of this ball. */
  ball?<T extends { seq: number }>(ball: T): T[];
  /** Everything on the WebSocket that is not a ball. */
  news?(message: { type: string }): object[];
  /** Null: the client never hears that the server has closed. */
  closeCode?(code: number): number | null;
}

/** Stands between a client and the server at `target`, and makes one mistake. */
export async function startSpoiled(target: string, fault: Fault) {
  const proxy = createServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const sent = Buffer.concat(chunks).toString();
      const headers = new Headers();
      for (const name of ['authorization', 'content-type', 'origin']) {
        const value = req.headers[name];
        if (typeof value === 'string') headers.set(name, value);
      }
      const { method = 'GET', url: path = '/' } = req;
      const real = await fetch(`http://${target}${path}`, { method, headers, body: sent || null });
      const text = await real.text();
      const answer: Passing = {
        ...{ method, path, sent, status: real.status, body: text ? JSON.parse(text) : undefined },
        headers: Object.fromEntries(real.headers),
      };
      fault.http?.(answer);
      delete answer.headers['content-length'];
      delete answer.headers['transfer-encoding'];
      delete answer.headers['content-encoding'];
      res.writeHead(answer.status, answer.headers);
      res.end(answer.body === undefined ? undefined : JSON.stringify(answer.body));
    })();
  });

  const sockets = new WebSocketServer({ server: proxy });
  sockets.on('connection', (client, req) => {
    const real = new WebSocket(`ws://${target}${req.url}`);
    real.on('message', (data) => {
      const message = JSON.parse(String(data)) as { type: string; seq: number };
      const change = message.type === 'ball' ? fault.ball : fault.news;
      for (const one of change?.(message) ?? [message]) client.send(JSON.stringify(one));
    });
    real.on('close', (code) => {
      if (code < 3000) return client.terminate();
      const changed = fault.closeCode ? fault.closeCode(code) : code;
      if (changed) client.close(changed);
    });
    real.on('error', () => client.terminate());
    client.on('close', () => real.terminate());
  });

  await new Promise<void>((resolve) => proxy.listen(0, resolve));
  return {
    url: `http://localhost:${(proxy.address() as AddressInfo).port}`,
    stop() {
      for (const client of sockets.clients) client.terminate();
      proxy.close();
      proxy.closeAllConnections();
    },
  };
}
