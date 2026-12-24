import { sides } from '../live/api';
import { announcement, isBigNews } from '../live/describe';
import { useLive } from '../live/store';

/** Only for screen readers: a wicket or the end of an over is read out by itself. */
export function Spoken() {
  const ball = useLive((state) => state.balls.filter(isBigNews).at(-1));
  const match = useLive((state) => state.match);
  const teams = ball && sides(match, ball);
  return (
    <p className="unseen" role="status">
      {teams && announcement(ball, teams.batting.name, teams.bowling.name)}
    </p>
  );
}
