import type { Scoreboard as Score } from '@krikbuzz/shared/types';
import type { MatchInfo, Team } from '../live/api';
import { goalText } from '../live/describe';
import type { Status } from '../live/socket';
import { useLive } from '../live/store';

const STATUS: Record<Status, string> = {
  connecting: 'Connecting…',
  live: 'Live',
  reconnecting: 'Reconnecting…',
};

export function Scoreboard() {
  const status = useLive((state) => state.status);
  const latest = useLive((state) => state.balls.at(-1));
  const match = useLive((state) => state.match);

  // Between two innings, the names of the new teams are on their way for a moment.
  const isStale = latest && (match?.cycle !== latest.cycle || match.innings !== latest.innings);
  const teams = match && !isStale ? battingFirst(match) : null;
  const score = latest?.score ?? match?.scoreboard ?? null;

  return (
    <div className="board">
      <h1 className="unseen">{match ? `${match.title}, live` : 'Live cricket'}</h1>
      <p className={`status ${status}`} role="status">
        {STATUS[status]}
      </p>
      <div className="teams">
        <Row team={teams?.batting} score={score} isBatting />
        <Row team={teams?.bowling} score={match?.firstInnings ?? null} />
      </div>
      <p className="goal">
        {teams &&
          score &&
          emphasize(goalText(score, teams.batting.shortName, teams.bowling.shortName))}
      </p>
    </div>
  );
}

function Row(props: { team?: Team; score: Score | null; isBatting?: boolean }) {
  const { team, score, isBatting = false } = props;
  return (
    <div className={isBatting ? 'row batting' : 'row'}>
      <i style={{ background: team?.color }} />
      <span className="team">{team?.shortName ?? '\u00a0'}</span>
      {team && score && (
        <b>
          {score.runs}/{score.wickets}
        </b>
      )}
      <small>{team && (score ? `${score.overs} overs` : 'yet to bat')}</small>
    </div>
  );
}

function battingFirst({ teams, battingTeam }: MatchInfo): { batting: Team; bowling: Team } | null {
  const batting = teams.find(({ name }) => name === battingTeam);
  const bowling = teams.find(({ name }) => name !== battingTeam);
  return batting && bowling ? { batting, bowling } : null;
}

/** Makes the numbers bold: "need **47 runs** from **33 balls**". */
function emphasize(text: string) {
  return text.split(/(\d+ \w+)/).map((part, i) => (i % 2 === 1 ? <b key={i}>{part}</b> : part));
}
