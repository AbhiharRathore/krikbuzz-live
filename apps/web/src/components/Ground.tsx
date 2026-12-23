import type { Ball } from '@krikbuzz/shared/types';
import type { CSSProperties } from 'react';
import { describeBall } from '../live/describe';
import { BATTER, GROUND, landing } from '../live/landing';

/** The latest ball, seen from above. A live ball moves; after catching up it just lies there. */
export function Ground({ ball, live }: { ball: Ball; live: boolean }) {
  const { x, y, inTheAir } = landing(ball);
  const style = { '--x': `${x}px`, '--y': `${y}px` } as CSSProperties;
  const { x: cx, y: cy, rx, ry } = GROUND;
  return (
    <section className="ground" aria-label="Latest ball">
      <svg viewBox="0 0 320 180" aria-hidden="true">
        <ellipse className="grass" cx={cx} cy={cy} rx={rx + 14} ry={ry + 11} />
        <ellipse className="rope" cx={cx} cy={cy} rx={rx} ry={ry} />
        <ellipse className="ring" cx={cx} cy={cy} rx={rx * 0.58} ry={ry * 0.6} />
        <rect className="pitch" x="114" y="80" width="92" height="20" rx="1" />
        <path className="crease" d="M124 80v20M196 80v20" />
        <path className={`stumps ${isBowled(ball) ? 'hit' : ''}`} d="M203 86v8" />
        <path className="stumps" d="M117 86v8" />
        {/* A new key starts the animation again. */}
        <g key={ball.seq} className={live ? 'moving' : ''} style={style}>
          <line className="path" pathLength="1" x1={BATTER.x} y1={BATTER.y} x2={x} y2={y} />
          <g className="ball">
            <circle className={inTheAir ? 'air' : ''} r="4" />
          </g>
        </g>
      </svg>
      <p className="result">
        <strong>{describeBall(ball)}</strong>
        <span>
          {ball.bowler} to {ball.batter}
        </span>
      </p>
    </section>
  );
}

const isBowled = ({ wicket }: Ball) => wicket?.kind === 'bowled' || wicket?.kind === 'stumped';
