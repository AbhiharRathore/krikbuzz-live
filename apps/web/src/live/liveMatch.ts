import type { Ball } from '@krikbuzz/shared/types';
import type { Following, FollowOptions, Status } from './followMatch';

const KEEP = 30;

/** What the page shows. */
export interface LiveMatch {
  status: Status;
  /** The newest balls, oldest first. */
  balls: Ball[];
  /** The ball that has just been bowled. Null after catching up: old balls are not animated. */
  liveSeq: number | null;
}

export const NOTHING_YET: LiveMatch = { status: 'connecting', balls: [], liveSeq: null };

/** Collects the balls for the page. Balls that are caught up appear together, not one by one. */
export function createLiveMatch(
  follow: (events: Pick<FollowOptions, 'onStatus' | 'onReset' | 'onBall'>) => Following,
  show: (match: LiveMatch) => void,
): Following {
  let match = NOTHING_YET;
  let balls: Ball[] = [];
  const update = (change: Partial<LiveMatch>) => show((match = { ...match, ...change }));

  return follow({
    onStatus(status) {
      // Until everything is caught up, the page keeps the last complete score.
      update(status === 'live' ? { status, balls, liveSeq: null } : { status });
    },
    onReset() {
      balls = [];
    },
    onBall(ball, live) {
      balls = [...balls, ball].slice(-KEEP);
      if (live) update({ balls, liveSeq: ball.seq });
    },
  });
}
