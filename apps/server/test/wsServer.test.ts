import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Ball, Closing, Hello, ReplayDone } from '@krikbuzz/shared/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { createHub, type Hub } from '../src/realtime/hub';
import { RingBuffer } from '../src/realtime/ringBuffer';
import { acceptWebSockets } from '../src/realtime/wsServer';
import { fakeBall, range } from './balls';

let ring: RingBuffer;
let hub: Hub;
let address: string;
let closeServer: () => void;

beforeEach(async () => {
  ring = new RingBuffer(300);
  hub = createHub();
  const server = createServer();
  acceptWebSockets(server, { matchId: 'demo', ring, hub });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  address = `ws://localhost:${(server.address() as AddressInfo).port}`;
  closeServer = () => server.close();
});
afterEach(async () => {
  await hub.close(0);
  closeServer();
});

const bowl = (seq: number) => hub.sendBall(ring.add(fakeBall(seq)));
const bowlUpTo = (last: number) => range(ring.latestSeq + 1, last).forEach(bowl);

type Message = Hello | Ball | ReplayDone | Closing;
function connect(path: string) {
  const messages: Message[] = [];
  const socket = new WebSocket(address + path);
  socket.on('message', (data) => messages.push(JSON.parse(String(data))));
  const closed = new Promise<number>((resolve) => socket.on('close', resolve));
  const seqs = () => messages.flatMap((m) => (m.type === 'ball' ? [m.seq] : []));
  const types = () => messages.map((m) => m.type);
  const isLive = () => vi.waitFor(() => expect(types()).toContain('replay_done'));
  return { socket, messages, closed, seqs, types, isLive };
}

describe('connecting', () => {
  it('starts with hello, then the missed balls, then replay_done, then live balls', async () => {
    bowlUpTo(5);
    const fan = connect('/ws?matchId=demo&since=3');
    await fan.isLive();
    bowl(6);
    await vi.waitFor(() => expect(fan.messages).toHaveLength(5));
    expect(fan.messages).toEqual([
      {
        type: 'hello',
        matchId: 'demo',
        latestSeq: 5,
        oldestSeq: 1,
        scoreboard: fakeBall(5).score,
        predictionWindow: { cycle: 1, innings: 1, over: 1 },
      },
      fakeBall(4),
      fakeBall(5),
      { type: 'replay_done', lastSeq: 5, truncated: false },
      fakeBall(6),
    ]);
  });

  it('works before the first ball', async () => {
    const fan = connect('/ws?matchId=demo&since=0');
    await fan.isLive();
    expect(fan.messages[0]).toMatchObject({ latestSeq: 0, oldestSeq: 0, scoreboard: { runs: 0 } });
    bowl(1);
    await vi.waitFor(() => expect(fan.seqs()).toEqual([1]));
  });

  it.each(['', '&since=5', '&since=999'])('sends only new balls for "%s"', async (since) => {
    bowlUpTo(5);
    const fan = connect(`/ws?matchId=demo${since}`);
    await fan.isLive();
    expect(fan.messages.at(-1)).toEqual({ type: 'replay_done', lastSeq: 5, truncated: false });
    bowl(6);
    await vi.waitFor(() => expect(fan.seqs()).toEqual([6]));
  });

  it('says so when some of the missed balls are gone', async () => {
    bowlUpTo(400); // the ring keeps 300
    const fan = connect('/ws?matchId=demo&since=0');
    await fan.isLive();
    expect(fan.seqs()).toEqual(range(101, 400));
    expect(fan.messages.at(-1)).toMatchObject({ type: 'replay_done', truncated: true });
  });

  it.each([
    ['/ws?matchId=nope&since=0', 4404],
    ['/ws?matchId=nope&since=abc', 4404],
    ['/ws', 4400],
    ['/ws?since=0', 4400],
    ['/ws?matchId=demo&since=abc', 4400],
    ['/ws?matchId=demo&since=-1', 4400],
    ['/ws?matchId=demo&since=', 4400],
  ])('says why, and closes %s with %i', async (path, code) => {
    const fan = connect(path);
    expect(await fan.closed).toBe(code);
    expect(fan.messages).toEqual([{ type: 'closing', code, message: expect.any(String) }]);
    expect(hub.size()).toBe(0);
  });

  it('survives a client that sends nonsense', async () => {
    const [bad, good] = [connect('/ws?matchId=demo'), connect('/ws?matchId=demo')];
    await Promise.all([bad.isLive(), good.isLive()]);
    bad.socket.send('x'.repeat(5000)); // over the limit
    await bad.closed;
    bowl(1);
    await vi.waitFor(() => expect(good.seqs()).toEqual([1]));
  });
});

describe('reconnecting', () => {
  it('gives 300 clients every ball exactly once while balls keep coming', async () => {
    bowlUpTo(250);
    const bowling = setInterval(() => bowl(ring.latestSeq + 1), 2);
    const fans: (ReturnType<typeof connect> & { since: number })[] = [];
    for (let i = 0; i < 300; i++) {
      const since = ring.latestSeq - (i % 200);
      fans.push({ since, ...connect(`/ws?matchId=demo&since=${since}`) });
      await new Promise((resolve) => setTimeout(resolve, i % 3));
    }
    await Promise.all(fans.map((fan) => fan.isLive()));
    clearInterval(bowling);
    const last = ring.latestSeq;
    await vi.waitFor(() => expect(fans.every((f) => f.seqs().at(-1) === last)).toBe(true), 5000);
    const wrong = fans.filter((f) => f.seqs().join() !== range(f.since + 1, last).join());
    expect(wrong.map((f) => f.since)).toEqual([]);
  }, 30_000);

  it('a client that comes back with its last seq has no gap and no repeat', async () => {
    bowlUpTo(10);
    const first = connect('/ws?matchId=demo&since=0');
    await first.isLive();
    first.socket.terminate();
    bowlUpTo(17);
    const second = connect(`/ws?matchId=demo&since=${first.seqs().at(-1)}`);
    await second.isLive();
    bowlUpTo(20);
    await vi.waitFor(() => expect([...first.seqs(), ...second.seqs()]).toEqual(range(1, 20)));
  });
});
