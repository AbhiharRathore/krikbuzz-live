import { useLive } from '../live/store';
import { BallList } from '../parts/BallList';

export function Scorecard() {
  const balls = useLive((state) => state.balls);
  return (
    <>
      <h2>Latest balls</h2>
      <BallList balls={balls} />
      <p className="small">This is a simulated match, and all players are made up.</p>
    </>
  );
}
