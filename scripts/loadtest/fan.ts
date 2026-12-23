import type { Ball, Hello, ReplayDone } from '@krikbuzz/shared/types';
import WebSocket from 'ws';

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

const FIRST_RETRY_MS = 500;
const LONGEST_RETRY_MS = 10_000;

/** One visitor. It reconnects like the website: soon at first, then slower, never all at once. */
export class Fan implements FanLog {
  startSeq = -1;
  readonly arrivals: Arrival[] = [];
  readonly events: { at: number; what: string }[] = [];
  droppedByTest = false;
  private socket!: WebSocket;
  private retryAfter = FIRST_RETRY_MS;
  private leaving = false;

  constructor(private readonly url: string) {
    this.connect();
  }

  /** The newest ball this fan has. */
  get lastSeq(): number {
    return this.arrivals.at(-1)?.seq ?? this.startSeq;
  }

  private connect(): void {
    const since = this.startSeq < 0 ? '' : `&since=${this.lastSeq}`;
    let live = false;
    this.socket = new WebSocket(this.url + since);
    this.socket.on('message', (data) => {
      const message = JSON.parse(String(data)) as Hello | Ball | ReplayDone;
      if (message.type === 'hello') {
        if (this.startSeq < 0) this.startSeq = message.latestSeq;
        this.retryAfter = FIRST_RETRY_MS;
        this.note('connected');
      } else if (message.type === 'replay_done') {
        live = true;
      } else if (message.type === 'ball') {
        const { seq, serverTs } = message;
        this.arrivals.push({ seq, serverTs, at: Date.now(), live });
      }
    });
    this.socket.on('error', (err) => this.note(`error: ${err.message}`));
    this.socket.on('close', (code) => {
      if (this.leaving) return;
      this.note(`closed with code ${code}`);
      setTimeout(() => this.connect(), this.retryAfter * (0.5 + Math.random()));
      this.retryAfter = Math.min(this.retryAfter * 2, LONGEST_RETRY_MS);
    });
  }

  private note(what: string): void {
    this.events.push({ at: Date.now(), what });
  }

  /** Cuts the connection without a word, like a phone that loses its network. */
  drop(): void {
    this.droppedByTest = true;
    this.note('dropped by the test');
    this.socket.terminate();
  }

  leave(): void {
    this.leaving = true;
    this.socket.terminate();
  }
}
