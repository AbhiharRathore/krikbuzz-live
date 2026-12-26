import { type Outcome, rollOver, verifyOver } from '@krikbuzz/shared/roll';
import { isInningsOver } from '@krikbuzz/shared/scoring';
import type { Ball, Bucket, OverId } from '@krikbuzz/shared/types';
import * as server from './api';
import { ApiError } from './api';
import { type Guess, isSameOver } from './guess';
import type { News } from './socket';

/** More than there are between the end of an over and the end of the next innings. */
const LOOK_BACK = 300;
/** The order of the votes in `counts`. */
const BUCKETS: Bucket[] = ['0-5', '6-10', '11+'];

/** What this device has found out about an over. */
export interface Proof {
  isFair: boolean;
  /** What it has just rolled, and what was bowled. */
  rolled: Outcome[];
  bowled: Ball[];
  /** The over that would have been bowled with one vote less: the one of this fan. */
  withoutYou: Outcome[];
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
    async check(over: OverId & Pick<Guess, 'bucket'>, newestSeq: number): Promise<Proof> {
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
        withoutYou: await rollWithout(over.bucket, { ...context, seed }, bowled[0]!),
        votes: counts.split('-').reduce((sum, n) => sum + Number(n), 0),
        isSealOwn: own !== undefined,
        ...{ bowled, counts, seal, secret: seed },
      };
    },
  };
}

/** The same secret with one vote less. The innings can end in the middle of this over, too. */
async function rollWithout(
  bucket: Bucket,
  { seed, ...context }: OverId & { seed: string; counts: string },
  first: Ball,
): Promise<Outcome[]> {
  const votes = context.counts.split('-').map(Number);
  votes[BUCKETS.indexOf(bucket)]! -= 1;
  const outcomes = await rollOver(seed, { ...context, counts: votes.join('-') });

  const { score } = first; // after the first ball, so its runs come off again
  let runs = score.runs - first.runsBat - first.extraRuns;
  let wickets = score.wickets - (first.wicket ? 1 : 0);
  let legalBalls = score.legalBalls - (first.isLegal ? 1 : 0);
  const end = outcomes.findIndex(({ runsBat, extraType, extraRuns, wicket }) => {
    runs += runsBat + extraRuns;
    if (wicket) wickets += 1;
    if (extraType !== 'wide' && extraType !== 'noball') legalBalls += 1;
    return isInningsOver({ runs, wickets, legalBalls, target: score.target });
  });
  return end === -1 ? outcomes : outcomes.slice(0, end + 1);
}

export const fairness = createFairness({ api: server });
