import type { Ball } from '@krikbuzz/shared/types';
import { ballLabel, commentary } from '../live/describe';
import { Chip } from './OverRow';

/** The newest ball first. */
export function BallList({ balls }: { balls: Ball[] }) {
  return (
    <ol className="ball-list">
      {[...balls].reverse().map((ball) => (
        <li key={ball.seq}>
          <span>{ballLabel(ball)}</span>
          <Chip ball={ball} />
          <span>{commentary(ball).rest}</span>
        </li>
      ))}
    </ol>
  );
}
