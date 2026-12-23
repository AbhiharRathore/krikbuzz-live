import type { Ball } from '@krikbuzz/shared/types';
import { describeBall, shortLabel } from '../live/describe';

export function BallChip({ ball }: { ball: Ball }) {
  const kind = ball.wicket ? 'wicket' : ball.runsBat === 4 || ball.runsBat === 6 ? 'boundary' : '';
  return (
    <span className={`chip ${kind}`} role="img" aria-label={describeBall(ball)}>
      {shortLabel(ball)}
    </span>
  );
}
