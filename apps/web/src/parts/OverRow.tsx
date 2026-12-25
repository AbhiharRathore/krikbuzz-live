import type { Ball } from '@krikbuzz/shared/types';
import { chipLabel, type Happened, thisOver } from '../live/describe';

/** The over so far: a circle for each ball, and a dashed one for each ball to come. */
export function OverRow({ balls }: { balls: Ball[] }) {
  const over = thisOver(balls);
  return (
    <section className="over">
      <h2>{over.title}</h2>
      <ol className="chips">
        {over.balls.map((ball) => (
          <li key={ball.seq}>
            <Chip ball={ball} />
          </li>
        ))}
        {Array.from({ length: over.toCome }, (_, i) => (
          <li key={`to-come-${i}`} className="chip to-come" aria-hidden="true" />
        ))}
      </ol>
    </section>
  );
}

export function Chip({ ball }: { ball: Happened }) {
  const { wicket, runsBat, extraType } = ball;
  const kind = wicket ? 'out' : extraType ? 'extra' : { 4: 'four', 6: 'six' }[runsBat];
  return <span className={`chip ${kind ?? ''}`}>{chipLabel(ball)}</span>;
}
