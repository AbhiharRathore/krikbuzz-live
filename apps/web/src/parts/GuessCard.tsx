import type { Ball, Bucket } from '@krikbuzz/shared/types';
import { fan, useFan } from '../live/fan';
import {
  deadline,
  isSameOver,
  latestResults,
  question,
  rangeLabel,
  remarkText,
  resultText,
  sharesOf,
} from '../live/guess';
import { useLive } from '../live/store';

const RANGES: [bucket: Bucket, mood: string][] = [
  ['0-5', 'Quiet over'],
  ['6-10', 'Steady over'],
  ['11+', 'Big over'],
];

/**
 * "How many runs in over 16?" The votes of the others stay hidden until the fan has picked. While
 * the page loads or has no network, the card is there, but its buttons are off.
 */
export function GuessCard({ latest }: { latest: Ball | undefined }) {
  const isOffline = useLive((state) => state.isOffline);
  const open = useFan((state) => state.open);
  const guesses = useFan((state) => state.guesses);
  const split = useFan((state) => state.split);
  const remark = useFan((state) => state.remark);
  const picked = open ? guesses.find((guess) => isSameOver(guess, open)) : undefined;
  const shares = picked ? sharesOf(split?.counts) : null;
  const isOff = !open || isOffline;
  const closes = isOffline ? "You're offline" : open && latest && deadline(open, latest);

  return (
    <section className="guess">
      <div className="question">
        <h2>{open ? question(open, latest ?? open) : 'How many runs in the next over?'}</h2>
        <span>{picked ? 'Good luck!' : closes}</span>
      </div>
      <div className={isOff ? 'ranges off' : 'ranges'}>
        {RANGES.map(([bucket, mood], i) => (
          <button
            key={bucket}
            type="button"
            aria-pressed={picked?.bucket === bucket}
            // Not `disabled`: that would take the focus away from somebody without a mouse.
            aria-disabled={isOff || picked !== undefined}
            onClick={() => !isOff && !picked && void fan.guess(bucket)}
          >
            {shares && <i style={{ width: `${shares[i]}%` }} />}
            <b>{rangeLabel(bucket)}</b>
            <small>{shares ? `${shares[i]}% of fans` : mood}</small>
          </button>
        ))}
      </div>
      <div className="result" role="status">
        <Result
          problem={open && remarkText(remark, open)}
          results={latest ? latestResults(guesses, latest).map(resultText) : []}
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
