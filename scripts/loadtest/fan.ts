import type { Ball, Closing, Hello } from '@krikbuzz/shared/types';
import WebSocket from 'ws';
import { type ConnectionEvents, followMatch, type Following } from '../../apps/web/src/live/socket';

export interface Arrival {
  seq: number;
  serverTs: number;
  /** When it arrived, on this computer's clock. */
  at: number;
  /** False for balls that were caught up after a connection. */
  live: boolean;
}

export interface FanLog {
  /** The newest ball when this fan first connected. Everything after it must arrive. */
  startSeq: number;
  arrivals: Arrival[];
  events: { at: number; what: string }[];
  droppedByTest: boolean;
}

/** One visitor. It connects, and reconnects, with the website's own code. */
export class Fan implements FanLog {
  startSeq = -1;
  readonly arrivals: Arrival[] = [];
  readonly events: { at: number; what: string }[] = [];
  droppedByTest = false;
  private socket: WebSocket | undefined;
  private readonly following: Following;

  /** `url`: the website, without a slash at the end. */
  constructor(private readonly url: string) {
    this.following = followMatch({
      connect: (since, on) => this.connect(since, on),
      newestSeq: async () => {
        const res = await fetch(`${url}/api/matches`);
        return ((await res.json()) as { matches: { latestSeq: number }[] }).matches[0]!.latestSeq;
      },
      onStatus() {},
      onReset() {}, // forget nothing: a ball that was skipped must count as missing
      onBall: ({ seq, serverTs }: Ball, live) => {
        // A new visitor also gets the 30 balls before. They were bowled before the test.
        if (seq > this.startSeq) this.arrivals.push({ seq, serverTs, at: Date.now(), live });
      },
    });
  }

  /** The newest ball this fan has. */
  get lastSeq(): number {
    return this.arrivals.at(-1)?.seq ?? this.startSeq;
  }

  private connect(since: number, on: ConnectionEvents): { close(): void } {
    const socket = new WebSocket(
      `${this.url.replace(/^http/, 'ws')}/ws?matchId=demo&since=${since}`,
    );
    this.socket = socket;
    let over = false;
    let why = 'silence'; // unless the server says goodbye
    socket.on('message', (data) => {
      const text = String(data);
      const message = JSON.parse(text) as Hello | Ball | Closing;
      if (message.type === 'hello' && this.startSeq < 0) this.startSeq = message.latestSeq;
      if (message.type === 'closing') why = 'goodbye';
      on.message(text);
    });
    socket.on('open', () => this.note('connected'));
    socket.on('error', (err) => {
      if (!over) this.note(`error: ${err.message}`);
    });
    socket.on('close', (code) => {
      if (over) return;
      over = true;
      this.note(`lost: code ${code}`);
      on.closed();
    });
    return {
      close: () => {
        if (over) return;
        over = true;
        this.note(`lost: ${why}`);
        socket.terminate();
      },
    };
  }

  private note(what: string): void {
    this.events.push({ at: Date.now(), what });
  }

  /** Cuts the connection without a word, like a phone that loses its network. */
  drop(): void {
    this.droppedByTest = true;
    this.note('dropped by the test');
    this.socket?.terminate();
  }

  leave(): void {
    this.following.stop();
  }
}
