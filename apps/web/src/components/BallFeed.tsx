import type { Ball } from '@krikbuzz/shared/types';
import { ballLabel, byOver, describeBall } from '../live/describe';
import { BallChip } from './BallChip';

export function BallFeed({ balls, liveSeq }: { balls: Ball[]; liveSeq: number | null }) {
  return (
    <section className="feed">
      <h2>Ball by ball</h2>
      {byOver(balls).map((over) => (
        <section key={over.key}>
          <h3>
            {over.title} <span>{over.bowler} bowling</span>
          </h3>
          <ol>
            {over.balls.map((ball) => (
              <li key={ball.seq} className={ball.seq === liveSeq ? 'new' : ''}>
                <span className="number">{ballLabel(ball)}</span>
                <BallChip ball={ball} />
                <span className="what">
                  <strong>{describeBall(ball)}</strong> {ball.batter}
                </span>
                <span className="after">
                  {ball.score.runs}/{ball.score.wickets}
                </span>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </section>
  );
}
