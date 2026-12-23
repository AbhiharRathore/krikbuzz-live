import { commentary } from '../live/describe';
import { useLive } from '../live/store';
import { BallList } from '../parts/BallList';
import { GuessCard } from '../parts/GuessCard';
import { OverRow } from '../parts/OverRow';

export function Match() {
  const balls = useLive((state) => state.balls);
  const latest = balls.at(-1);
  if (!latest) return <p>The first ball is coming up.</p>;
  const { head, rest } = commentary(latest);
  return (
    <>
      <div className="now">
        <OverRow balls={balls} />
        <p className="commentary">
          <b>{head}</b> {rest}
        </p>
      </div>
      <GuessCard balls={balls} />
      {/* Only on a laptop: on a phone, the ground needs the room. */}
      <section className="last-balls">
        <h2>Last few balls</h2>
        <BallList balls={balls.slice(-9, -1)} />
      </section>
    </>
  );
}
