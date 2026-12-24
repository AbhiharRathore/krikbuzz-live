import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import WebSocket, { WebSocketServer } from 'ws';
import { type Client, createHub, type Hub } from '../src/realtime/hub';

let hub: Hub;
let url: string;
let close: () => void;
/** The server's side of every connection, in the order they were made. */
let clients: Client[];
let browsers: WebSocket[];

beforeEach(() => setup(60_000)); // no pings during most tests
afterEach(() => teardown());

async function setup(pingEveryMs: number) {
  hub = createHub({ pingEveryMs });
  clients = [];
  browsers = [];
  const server = createServer();
  const sockets = new WebSocketServer({ server });
  sockets.on('connection', (socket) => clients.push(hub.add(socket)));
  await new Promise<void>((resolve) => server.listen(0, resolve));
  url = `ws://localhost:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
}
async function teardown() {
  for (const browser of browsers) browser.terminate();
  await hub.close(0);
  close();
}

/** Connects one browser, and collects what it receives. */
async function connect(options?: WebSocket.ClientOptions) {
  const count = clients.length;
  const received: string[] = [];
  const browser = new WebSocket(url, options);
  browsers.push(browser);
  browser.on('message', (data) => received.push(String(data)));
  const closed = new Promise<number>((resolve) => browser.on('close', resolve));
  await vi.waitFor(() => expect(clients.length).toBe(count + 1));
  return { browser, client: clients[count]!, received, closed };
}
const ball = (seq: number, text = `ball ${seq}`) => ({ seq, text });

it('sends each ball to every live client', async () => {
  const [a, b] = [await connect(), await connect()];
  a.client.replaying = b.client.replaying = false;
  hub.sendBall(ball(1));
  hub.sendBall(ball(2));
  await vi.waitFor(() => expect(b.received).toEqual(['ball 1', 'ball 2']));
  expect(a.received).toEqual(b.received);
});

it('keeps balls waiting for a client that is still catching up', async () => {
  const { client, received } = await connect();
  expect(client.replaying).toBe(true); // every client starts this way
  hub.sendBall(ball(1));
  expect(client.waiting).toEqual([ball(1)]);
  client.replaying = false;
  hub.sendBall(ball(2));
  await vi.waitFor(() => expect(received).toEqual(['ball 2']));
});

it('cuts off a client that reads too slowly, and nobody else', async () => {
  const slow = await connect();
  const fast = await connect();
  slow.client.replaying = fast.client.replaying = false;
  slow.browser.pause(); // stops reading, so the data piles up on the server
  const big = 'x'.repeat(200_000);
  for (let seq = 1; seq <= 100; seq++) {
    hub.sendBall(ball(seq, big));
    await new Promise((resolve) => setImmediate(resolve));
  }
  expect(slow.client.socket.readyState).not.toBe(WebSocket.OPEN);
  await vi.waitFor(() => expect(fast.received).toHaveLength(100), 5000);
  expect(fast.client.socket.readyState).toBe(WebSocket.OPEN);
});

it('drops a client that stops answering pings, and keeps one that answers', async () => {
  await teardown();
  await setup(100);
  const silent = await connect({ autoPong: false });
  const alive = await connect();
  await silent.closed;
  await new Promise((resolve) => setTimeout(resolve, 250));
  expect(hub.size()).toBe(1);
  expect(alive.client.socket.readyState).toBe(WebSocket.OPEN);
});

it('forgets a client that leaves', async () => {
  const { browser } = await connect();
  expect(hub.size()).toBe(1);
  browser.close();
  await vi.waitFor(() => expect(hub.size()).toBe(0));
});

it('says why, and closes everybody with code 1012, spread over time so they do not all return at once', async () => {
  const all = [await connect(), await connect(), await connect(), await connect()];
  const times: number[] = [];
  const codes = all.map((c) => c.closed.then((code) => (times.push(Date.now()), code)));
  expect(await hub.close(400)).toBe(0);
  expect(await Promise.all(codes)).toEqual([1012, 1012, 1012, 1012]);
  for (const { received } of all) {
    expect(received.map((text) => JSON.parse(text))).toEqual([
      { type: 'closing', code: 1012, message: 'The server is restarting' },
    ]);
  }
  expect(Math.max(...times) - Math.min(...times)).toBeGreaterThan(200);
});

it('says how many clients did not answer the goodbye, and does not wait for them', async () => {
  await connect();
  const deaf = await connect();
  deaf.browser.pause(); // still connected, but it no longer reads
  const start = Date.now();
  expect(await hub.close(0)).toBe(1);
  expect(Date.now() - start).toBeLessThan(2000);
});
