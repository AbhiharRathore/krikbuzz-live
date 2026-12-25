import type { OverId } from '@krikbuzz/shared/types';
import { count, type Happened } from '../live/describe';
import { fairness, type Proof } from '../live/fairness';
import { useLive } from '../live/store';
import { Chip } from '../parts/OverRow';
import { Reveal } from './Reveal';

/** "Was it fair?" The check happens on this device: see `fairness.ts`. */
export function Fair({ over }: { over: OverId | undefined }) {
  const newestSeq = useLive((state) => state.balls.at(-1)?.seq ?? 0);
  return (
    <Reveal
      label={over && 'Was it fair?'}
      title={(proof) => {
        if (!proof) return 'Was it fair?';
        return proof.isFair ? 'Yes, it was fair' : 'It does not match';
      }}
      load={() => fairness.check(over!, newestSeq)}
    >
      {(proof) => <Found {...proof} />}
    </Reveal>
  );
}

function Found({ rolled, bowled, votes, counts, seal, secret, isSealOwn }: Proof) {
  return (
    <div className="proof">
      <p>
        The secret for over {bowled[0]!.over + 1} was sealed before anyone voted. Your device just
        opened it, mixed in the {count(votes, 'fan vote')} and rolled the over again.
      </p>
      <h2>What you just rolled</h2>
      <Chips balls={rolled} />
      <h2>What was bowled</h2>
      <Chips balls={bowled} />
      <details>
        <summary>Show the proof</summary>
        <dl>
          <dt>Seal, {isSealOwn ? 'on this device since before the over' : 'from the server'}</dt>
          <dd>{seal}</dd>
          <dt>Secret</dt>
          <dd>{secret}</dd>
          <dt>Votes for 0–5, 6–10 and 11+</dt>
          <dd>{counts}</dd>
        </dl>
      </details>
    </div>
  );
}

function Chips({ balls }: { balls: Happened[] }) {
  return (
    <ol className="chips">
      {balls.map((ball, i) => (
        <li key={i}>
          <Chip ball={ball} />
        </li>
      ))}
    </ol>
  );
}
