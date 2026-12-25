import { commentary } from '../live/describe';
import { useLive } from '../live/store';
import { AlertMe } from '../parts/AlertMe';
import { BallList } from '../parts/BallList';
import { GuessCard } from '../parts/GuessCard';
import { OverRow } from '../parts/OverRow';
import { WinBar } from '../parts/WinBar';

export function Match() {
  const balls = useLive((state) => state.balls);
  const latest = balls.at(-1);
  const said = latest && commentary(latest);
  return (
    <>
      <WinBar latest={latest} />
      <div className="now">
        <OverRow balls={balls} />
        <p className="commentary">
          <b>{said?.head}</b> {said?.rest}
        </p>
      </div>
      <GuessCard balls={balls} />
      <AlertMe />
      {/* Only on a laptop: on a phone, the ground needs the room. */}
      {balls.length > 1 && (
        <section className="last-balls">
          <h2>Last few balls</h2>
          <BallList balls={balls.slice(-9, -1)} />
        </section>
      )}
    </>
  );
}
