import { BallFeed } from './components/BallFeed';
import { ConnectionPill } from './components/ConnectionPill';
import { Ground } from './components/Ground';
import { LastBalls } from './components/LastBalls';
import { Scoreboard } from './components/Scoreboard';
import { useLiveMatch, useMatchInfo } from './live/hooks';

export function App() {
  const { status, balls, liveSeq } = useLiveMatch();
  const latest = balls.at(-1);
  const info = useMatchInfo(latest);

  return (
    <>
      <header className="top">
        <p className="name">Krikbuzz Live</p>
        <ConnectionPill status={status} />
      </header>
      <main>
        <div className="now">
          {latest ? (
            <>
              <Scoreboard score={latest.score} info={info} />
              <Ground ball={latest} live={latest.seq === liveSeq} />
              <LastBalls balls={balls} />
            </>
          ) : (
            <p className="waiting">
              {status === 'reconnecting'
                ? 'The match cannot be reached right now. Trying again…'
                : 'Getting the score…'}
            </p>
          )}
        </div>
        {latest && <BallFeed balls={balls} liveSeq={liveSeq} />}
      </main>
      <footer>
        This is a simulated match, and all players are made up. The direction of the ball on the
        field is only for show.
      </footer>
    </>
  );
}
