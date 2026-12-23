import type { Ball } from '@krikbuzz/shared/types';
import { BallChip } from './BallChip';

export function LastBalls({ balls }: { balls: Ball[] }) {
  const last = balls.slice(-12);
  return (
    <section>
      <h2>Last 12 balls</h2>
      <ol className="last-balls">
        {last.map((ball, i) => {
          const before = last[i - 1];
          const newOver = before && before.over !== ball.over;
          return (
            <li key={ball.seq} className={newOver ? 'new-over' : ''}>
              <BallChip ball={ball} />
            </li>
          );
        })}
      </ol>
    </section>
  );
}
