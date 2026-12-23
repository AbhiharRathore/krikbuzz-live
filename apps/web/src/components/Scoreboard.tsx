import type { Scoreboard as Score } from '@krikbuzz/shared/types';
import type { MatchInfo } from '../live/api';
import { chaseText } from '../live/describe';

export function Scoreboard({ score, info }: { score: Score; info: MatchInfo | null }) {
  const { runs, wickets, overs, runRate, requiredRate, target } = score;
  const chase = chaseText(score);
  return (
    <section className="score">
      <h1>{info?.title ?? 'Live match'}</h1>
      {/* Keeps its height while the name of the next team is on its way. */}
      <p className="team">{info ? `${info.battingTeam} batting` : '\u00a0'}</p>
      <p className="total">
        <strong>
          {runs}/{wickets}
        </strong>{' '}
        <span>{overs} overs</span>
      </p>
      {chase && <p className="chase">{chase}</p>}
      <dl className="rates">
        <Rate name="Run rate" value={runRate.toFixed(2)} />
        {target !== null && <Rate name="Required rate" value={requiredRate?.toFixed(2) ?? '–'} />}
        {target !== null && <Rate name="Target" value={String(target)} />}
      </dl>
    </section>
  );
}

function Rate({ name, value }: { name: string; value: string }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  );
}
