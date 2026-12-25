import type { InningsCard, Scorecard as Card } from '@krikbuzz/shared/types';
import { type MouseEvent, useEffect, useState } from 'react';
import { fetchScorecard } from '../live/api';
import { howOut } from '../live/describe';
import { loadBallsFrom, useLive } from '../live/store';
import { BallList } from '../parts/BallList';
import { Summary } from '../parts/Summary';

export function Scorecard() {
  const balls = useLive((state) => state.balls);
  const summary = useLive((state) => state.summary);
  const card = useCard(balls.at(-1)?.seq);
  if (!card) return <p className="muted">Loading the scorecard…</p>;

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
      {own.length > 0 && !isComplete && (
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

/** Asks for the card again after every ball. The numbers always come from the server. */
function useCard(latestSeq: number | undefined): Card | null {
  const [card, setCard] = useState<Card | null>(null);
  useEffect(() => {
    // On a slow network, an older answer can come after a newer one.
    const keepNewer = (next: Card) =>
      setCard((last) => (last && last.asOfSeq > next.asOfSeq ? last : next));
    fetchScorecard().then(keepNewer, () => {}); // the next ball asks again
  }, [latestSeq]);
  return card;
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
