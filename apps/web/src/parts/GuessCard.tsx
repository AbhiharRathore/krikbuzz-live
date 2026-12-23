import type { Ball, Bucket } from '@krikbuzz/shared/types';
import { count, thisOver } from '../live/describe';
import { fan, useFan } from '../live/fan';
import {
  isSameOver,
  latestResults,
  question,
  rangeLabel,
  refusalText,
  resultText,
  sharesOf,
} from '../live/guess';

const RANGES: [bucket: Bucket, mood: string][] = [
  ['0-5', 'Quiet over'],
  ['6-10', 'Steady over'],
  ['11+', 'Big over'],
];

/** "How many runs in over 16?" The votes of the others stay hidden until the fan has picked. */
export function GuessCard({ balls }: { balls: Ball[] }) {
  const open = useFan((state) => state.open);
  const guesses = useFan((state) => state.guesses);
  const split = useFan((state) => state.split);
  const refusal = useFan((state) => state.refusal);
  if (!open) return null;

  const latest = balls.at(-1)!;
  const picked = guesses.find((guess) => isSameOver(guess, open));
  const shares = picked ? sharesOf(split?.counts) : null;
  const { toCome } = thisOver(balls);
  const closes = toCome > 0 ? `Closes in ${count(toCome, 'ball')}` : 'Closes now';

  return (
    <section className="guess">
      <div className="question">
        <h2>{question(open, latest)}</h2>
        <span>{picked ? 'Good luck!' : closes}</span>
      </div>
      <div className="ranges">
        {RANGES.map(([bucket, mood], i) => (
          <button
            key={bucket}
            type="button"
            aria-pressed={picked?.bucket === bucket}
            disabled={picked !== undefined}
            onClick={() => void fan.guess(bucket)}
          >
            {shares && <i style={{ width: `${shares[i]}%` }} />}
            <b>{rangeLabel(bucket)}</b>
            <small>{shares ? `${shares[i]}% of fans` : mood}</small>
          </button>
        ))}
      </div>
      <div className="result" role="status">
        <Result
          problem={refusalText(refusal, open)}
          results={latestResults(guesses, latest).map(resultText)}
        />
      </div>
    </section>
  );
}

function Result(props: { problem: string | null; results: ReturnType<typeof resultText>[] }) {
  const { problem, results } = props;
  if (problem) return <b>{problem}</b>;
  if (results.length === 0) return <p>Right range: 10 points. One range away: 3.</p>;
  return results.map(({ text, points }) => (
    <p key={text}>
      {text} <b>{points}</b>
    </p>
  ));
}
