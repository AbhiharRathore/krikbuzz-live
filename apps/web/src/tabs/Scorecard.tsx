import { howOut } from '@krikbuzz/shared/howOut';
import type { InningsCard } from '@krikbuzz/shared/types';
import { type MouseEvent, useEffect } from 'react';
import { isCutOff, loadBallsFrom, loadCard, useLive } from '../live/store';
import { BallList } from '../parts/BallList';
import { Summary } from '../parts/Summary';

export function Scorecard() {
  const balls = useLive((state) => state.balls);
  const summary = useLive((state) => state.summary);
  const card = useLive((state) => state.card);
  const isOld = useLive(isCutOff);
  const latestSeq = balls.at(-1)?.seq;
  // Again after every ball. The numbers always come from the server.
  useEffect(() => void loadCard(), [latestSeq]);

  const loading = isOld ? 'The scorecard needs a connection.' : 'Loading the scorecard…';
  if (!card) return <p className="muted">{loading}</p>;

  const innings = [...card.innings].reverse(); // the team that is batting comes first
  const own = balls.filter(({ seq }) => seq >= card.firstSeq);
  const isComplete = own[0]?.seq === card.firstSeq;
  const isOfThisMatch = summary?.cycle === balls.at(-1)?.cycle;

  async function showEveryBall({ currentTarget }: MouseEvent<HTMLElement>, firstSeq: number) {
    const panel = currentTarget.closest<HTMLElement>('.content');
    await loadBallsFrom(firstSeq);
    panel?.focus({ preventScroll: true }); // the button is gone, and the arrow keys scroll here
  }

  return (
    <>
      {isOld && innings[0] && (
        <p className="muted">No connection. Scorecard after {innings[0].score.overs} overs.</p>
      )}
      {summary && isOfThisMatch && <Summary title="The first innings in short" {...summary} />}
      {innings.map((team) => (
        <Innings key={team.innings} {...team} />
      ))}
      {summary && !isOfThisMatch && <Summary title="The last match in short" {...summary} />}
      {own.length > 0 && <h2>{isComplete ? 'Every ball' : 'Latest balls'}</h2>}
      {innings.map(({ innings, battingTeam }) => {
        const list = own.filter((ball) => ball.innings === innings);
        return (
          list.length > 0 && (
            <section key={innings}>
              <h3>{battingTeam} batting</h3>
              <BallList balls={list} />
            </section>
          )
        );
      })}
      {own.length > 0 && !isComplete && !isOld && (
        <button
          type="button"
          className="link"
          onClick={(event) => void showEveryBall(event, card.firstSeq)}
        >
          Show every ball of this match
        </button>
      )}
      <p className="small">This is a simulated match, and all players are made up.</p>
    </>
  );
}

function Innings({ battingTeam, score, extras, batting, bowling }: InningsCard) {
  return (
    <section>
      <div className="total">
        <h2>{battingTeam}</h2>
        <b>
          {score.runs}/{score.wickets}
        </b>
      </div>
      <table>
        <thead>
          <tr>
            <th>Batter</th>
            <th>Runs</th>
            <th>Balls</th>
          </tr>
        </thead>
        <tbody>
          {batting.map(({ name, out, runs, balls }) => (
            <tr key={name}>
              <td>
                {name}
                <small>{howOut(out, score)}</small>
              </td>
              <td>
                <b>{runs}</b>
              </td>
              <td>{balls}</td>
            </tr>
          ))}
          <tr>
            <td>
              Extras
              <small>wides, no balls and byes</small>
            </td>
            <td>
              <b>{extras}</b>
            </td>
            <td />
          </tr>
        </tbody>
      </table>
      <table>
        <thead>
          <tr>
            <th>Bowler</th>
            <th>Overs</th>
            <th>Runs</th>
            <th>Wickets</th>
          </tr>
        </thead>
        <tbody>
          {bowling.map(({ name, overs, runs, wickets }) => (
            <tr key={name}>
              <td>{name}</td>
              <td>{overs}</td>
              <td>{runs}</td>
              <td>
                <b>{wickets}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
