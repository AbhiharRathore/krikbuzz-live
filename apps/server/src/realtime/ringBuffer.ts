import type { Ball, Commentary } from '@krikbuzz/shared/types';
import { HISTORY_BALLS } from '../matches/repo';

export interface StoredBall {
  seq: number;
  /** The ball as JSON. It is made once, and everybody is sent the same text. */
  text: string;
}

/** The newest balls, in memory, so that catching up never has to ask the database. */
export class RingBuffer {
  private balls: StoredBall[] = [];
  /** The newest ball. Undefined before the first one. */
  latest: Ball | undefined;

  constructor(private readonly size = HISTORY_BALLS) {}

  /** 0 when empty, like latestSeq. */
  get oldestSeq(): number {
    return this.balls[0]?.seq ?? 0;
  }

  get latestSeq(): number {
    return this.latest?.seq ?? 0;
  }

  add(ball: Ball): StoredBall {
    // Balls always follow each other. If some are missing here, start again from this one:
    // then `truncated` tells clients the truth instead of hiding a hole.
    if (ball.seq !== this.latestSeq + 1) this.balls = [];
    const stored = { seq: ball.seq, text: JSON.stringify(ball) };
    this.balls.push(stored);
    if (this.balls.length > this.size) this.balls.shift();
    this.latest = ball;
    return stored;
  }

  /**
   * Adds the commentary to its ball. A client that is catching up holds the same `StoredBall`, so
   * it gets the commentary too if the ball has not been sent yet.
   */
  comment({ ballSeq, text, source }: Commentary): void {
    const stored = this.balls[ballSeq - this.oldestSeq];
    if (!stored) return;
    const ball = JSON.parse(stored.text) as Ball;
    stored.text = JSON.stringify({ ...ball, commentary: text, commentarySource: source });
  }

  /** Balls after `since`, oldest first. `truncated` means that some of them are gone. */
  after(since: number): { balls: StoredBall[]; truncated: boolean } {
    return {
      balls: this.balls.filter((ball) => ball.seq > since),
      truncated: this.oldestSeq > since + 1,
    };
  }
}
