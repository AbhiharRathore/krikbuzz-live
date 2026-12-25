import { ApiError, fetchBalls } from '../live/api';
import { count } from '../live/describe';
import { Reveal } from '../sheets/Reveal';
import { BallList } from './BallList';

/** "See the 49 balls behind this": where the numbers in a sentence come from. */
export function Behind({ sources }: { sources: number[] }) {
  const name = count(sources.length, 'ball');
  // Not from the page: it forgets them sooner than the server.
  async function load() {
    const balls = await fetchBalls(Math.min(...sources) - 1);
    const found = balls.filter(({ seq }) => sources.includes(seq));
    if (found.length < sources.length) throw new ApiError('gone');
    return found;
  }
  return (
    <Reveal label={`See the ${name} behind this`} className="behind" title={() => name} load={load}>
      {(balls) => <BallList balls={balls} />}
    </Reveal>
  );
}
