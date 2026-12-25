import { type Outcome, rollOver, verifyOver } from '@krikbuzz/shared/roll';
import type { Ball, OverId } from '@krikbuzz/shared/types';
import * as server from './api';
import { ApiError } from './api';
import { isSameOver } from './guess';
import type { News } from './socket';

/** More than there are between the end of an over and the end of the next innings. */
const LOOK_BACK = 300;

/** What this device has found out about an over. */
export interface Proof {
  isFair: boolean;
  /** What it has just rolled, and what was bowled. */
  rolled: Outcome[];
  bowled: Ball[];
  votes: number;
  counts: string;
  seal: string;
  secret: string;
  /** True if this device already had the seal before the over began. */
  isSealOwn: boolean;
}

/**
 * Checks overs here, so that nobody has to believe the server. Before an over, everybody gets its
 * seal, the hash of a secret. After it they get the secret, which must fit the seal, and together
 * with the votes it must give exactly the balls that were bowled.
 */
export function createFairness({ api }: { api: Pick<typeof server, 'fetchRolls' | 'fetchBalls'> }) {
  const seals = new Map<string, string>();
  const keyOf = ({ cycle, innings, over }: OverId) => `${cycle}.${innings}.${over}`;

  return {
    onNews(news: News): void {
      if (news.type === 'prediction_window') seals.set(keyOf(news), news.commit);
    },

    /** Throws "gone" if the over is not finished, or too long ago. */
    async check(over: OverId, newestSeq: number): Promise<Proof> {
      const [rolls, balls] = await Promise.all([
        api.fetchRolls(),
        api.fetchBalls(Math.max(0, newestSeq - LOOK_BACK)),
      ]);
      const roll = rolls.find((other) => isSameOver(other, over));
      const bowled = balls.filter((ball) => isSameOver(ball, over));
      if (!roll?.seed || !roll.counts || bowled.length === 0) throw new ApiError('gone');

      const { cycle, innings, counts, seed } = roll;
      const own = seals.get(keyOf(over));
      const seal = own ?? roll.commit;
      const context = { cycle, innings, over: roll.over, counts };
      return {
        isFair: await verifyOver(seed, seal, context, bowled),
        rolled: (await rollOver(seed, context)).slice(0, bowled.length),
        votes: counts.split('-').reduce((sum, n) => sum + Number(n), 0),
        isSealOwn: own !== undefined,
        ...{ bowled, counts, seal, secret: seed },
      };
    },
  };
}

export const fairness = createFairness({ api: server });
