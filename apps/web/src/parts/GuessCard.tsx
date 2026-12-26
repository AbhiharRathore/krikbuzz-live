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
import { Fair } from '../sheets/Fair';

const RANGES: [bucket: Bucket, mood: string][] = [
  ['0-5', 'Quiet over'],
  ['6-10', 'Steady over'],
  ['11+', 'Big over'],
];

/**
 * "How many runs in over 16?" The votes of the others stay hidden until the fan has picked. While
 * the page loads or has no network, the card is there, but its buttons are off.
 */
export function GuessCard({ balls }: { balls: Ball[] }) {
  const latest = balls.at(-1);
  const isOffline = useLive((state) => state.isOffline);
  const open = useFan((state) => state.open);
  const guesses = useFan((state) => state.guesses);
  const split = useFan((state) => state.split);
  const remark = useFan((state) => state.remark);
  const problem = open && remarkText(remark, open);
  const results = problem ? [] : latestResults(guesses, balls);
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
      <div className="result">
        <div role="status">
          {problem && <b>{problem}</b>}
          {!problem && results.length === 0 && (
            <p>Your vote changes the dice. Right range: 10 points. One range away: 3.</p>
          )}
          {results.map((guess) => (
            <Result key={`${guess.innings}.${guess.over}`} {...resultText(guess, balls)} />
          ))}
        </div>
        <Fair over={results.find(({ status }) => status === 'scored')} />
      </div>
    </section>
  );
}

function Result({ text, points, isAbandoned }: ReturnType<typeof resultText>) {
  return (
    <p>
      {isAbandoned && <b>Abandoned. </b>}
      {text} <b>{points}</b>
    </p>
  );
}
