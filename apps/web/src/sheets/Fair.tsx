import { chipLabel, count, type Happened, totalText } from '../live/describe';
import { fairness, type Proof } from '../live/fairness';
import type { Guess } from '../live/guess';
import { useLive } from '../live/store';
import { Chip } from '../parts/OverRow';
import { Reveal } from './Reveal';

const sameBalls = (a: Happened[], b: Happened[]) =>
  a.map(chipLabel).join() === b.map(chipLabel).join();

/**
 * What the vote of this fan has changed, and whether the over was fair. Both are worked out on
 * this device: see `fairness.ts`.
 */
export function Fair({ over }: { over: Guess | undefined }) {
  const newestSeq = useLive((state) => state.balls.at(-1)?.seq ?? 0);
  return (
    <Reveal
      label={over && 'What changed?'}
      className="changed"
      title={(proof) => {
        if (!proof) return 'What changed?';
        if (!proof.isFair) return 'It does not match';
        const isSame = sameBalls(proof.bowled, proof.withoutYou);
        return isSame ? 'The same over, this time' : 'You changed this over';
      }}
      load={() => fairness.check(over!, newestSeq)}
    >
      {(proof) => <Found {...proof} />}
    </Reveal>
  );
}

function Found(proof: Proof) {
  const { rolled, bowled, withoutYou, votes, counts, seal, secret, isFair, isSealOwn } = proof;
  return (
    <div className="proof">
      {isFair && (
        <>
          <h2>With your vote: {totalText(bowled)}</h2>
          <Chips balls={bowled} />
          <h2>Without it: {totalText(withoutYou)}</h2>
          <Chips balls={withoutYou} isGhost />
          <p>Every vote goes into the dice. Without yours, the pale over would have been bowled.</p>
        </>
      )}
      <details open={!isFair}>
        <summary>{isFair ? 'Was it fair? Yes. See the proof' : 'See what is wrong'}</summary>
        <p>
          The secret for over {bowled[0]!.over + 1} was sealed before anyone voted. Your device just
          opened it, mixed in the {count(votes, 'fan vote')} and rolled the over again.
        </p>
        <h2>What you just rolled</h2>
        <Chips balls={rolled} />
        <h2>What was bowled</h2>
        <Chips balls={bowled} />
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

function Chips({ balls, isGhost }: { balls: Happened[]; isGhost?: boolean }) {
  return (
    <ol className={isGhost ? 'chips ghost' : 'chips'}>
      {balls.map((ball, i) => (
        <li key={i}>
          <Chip ball={ball} />
        </li>
      ))}
    </ol>
  );
}
