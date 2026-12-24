import type { Scoreboard as Score } from '@krikbuzz/shared/types';
import { sides, type Team } from '../live/api';
import { goalText, statusText } from '../live/describe';
import { useLive } from '../live/store';

export function Scoreboard({ onHelp }: { onHelp(): void }) {
  const status = useLive((state) => state.status);
  const isOffline = useLive((state) => state.isOffline);
  const latest = useLive((state) => state.balls.at(-1));
  const match = useLive((state) => state.match);

  const teams = sides(match, latest);
  const score = teams ? (latest?.score ?? match!.scoreboard) : undefined;
  // Before the first ball, nobody knows who bats first.
  const [first, second] = latest || !match ? [] : match.teams;

  return (
    <div className="board">
      <h1 className="unseen">{match ? `${match.title}, live` : 'Live cricket'}</h1>
      <div className="top">
        <p className={`status ${isOffline ? 'offline' : status}`} role="status">
          {statusText({ status, isOffline }, score ?? latest?.score ?? null)}
        </p>
        <button type="button" className="help" onClick={onHelp}>
          New to cricket?
        </button>
      </div>
      <div className="teams">
        <Row team={teams?.batting ?? first} score={score} isBatting />
        <Row team={teams?.bowling ?? second} score={teams ? match!.firstInnings : undefined} />
      </div>
      <p className="goal">
        {first && !teams && 'First ball coming up'}
        {teams &&
          score &&
          emphasize(goalText(score, teams.batting.shortName, teams.bowling.shortName))}
      </p>
    </div>
  );
}

interface RowProps {
  team?: Team;
  /** Null for a team that has not batted, and undefined while the page does not know it. */
  score?: Score | null;
  isBatting?: boolean;
}

function Row({ team, score, isBatting = false }: RowProps) {
  return (
    <div className={isBatting ? 'row batting' : 'row'}>
      <i style={{ background: team?.color }} />
      <span className="team">{team?.shortName ?? '\u00a0'}</span>
      <b>{score ? `${score.runs}/${score.wickets}` : score === undefined && '–'}</b>
      <small>{score ? `${score.overs} overs` : score === null && 'yet to bat'}</small>
    </div>
  );
}

/** Makes the numbers bold: "need **47 runs** from **33 balls**". */
function emphasize(text: string) {
  return text.split(/(\d+ \w+)/).map((part, i) => (i % 2 === 1 ? <b key={i}>{part}</b> : part));
}
