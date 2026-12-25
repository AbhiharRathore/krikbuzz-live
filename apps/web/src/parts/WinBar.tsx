import type { Ball } from '@krikbuzz/shared/types';
import { useLive } from '../live/store';

/** The chance of winning, as the server sends it. The first team is always on the left. */
export function WinBar({ latest }: { latest: Ball | undefined }) {
  const [left, right] = useLive((state) => state.match)?.teams ?? [];
  const chance = latest?.winChance;
  if (!left || !right || chance === undefined) return <div className="win" />;
  const percent = Math.round(chance * 100);
  return (
    <div className="win">
      <div className="bar" style={{ background: right.color }}>
        <i style={{ width: `${percent}%`, background: left.color }} />
      </div>
      <p>
        <span>
          <b>{percent}%</b> {left.shortName}
        </span>
        <span className="muted">Chance of winning</span>
        <span>
          {right.shortName} <b>{100 - percent}%</b>
        </span>
      </p>
    </div>
  );
}
