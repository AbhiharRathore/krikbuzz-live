import type { Ball } from '@krikbuzz/shared/types';
import { expect, it } from 'vitest';
import { fakeBall, range } from '../../server/test/balls';
import type { FollowOptions } from '../src/live/followMatch';
import { createLiveMatch, type LiveMatch } from '../src/live/liveMatch';

/** A page that shows the match, and a way to play the part of followMatch. */
function open() {
  const shown: LiveMatch[] = [];
  let events!: Pick<FollowOptions, 'onStatus' | 'onReset' | 'onBall'>;
  createLiveMatch(
    (given) => {
      events = given;
      return { wake() {}, stop() {} };
    },
    (match) => shown.push(match),
  );
  const replay = (first: number, last: number) => {
    for (const seq of range(first, last)) events.onBall(fakeBall(seq), false);
  };
  const seqs = (balls: Ball[]) => balls.map((ball) => ball.seq);
  return { shown, events, replay, seqs, latest: () => shown.at(-1)! };
}

it('shows old balls once, when all of them are there, and then every new one', () => {
  const { shown, events, replay, seqs, latest } = open();
  replay(1, 30);
  expect(shown).toEqual([]);
  events.onStatus('live');
  expect(shown).toHaveLength(1);
  expect(seqs(latest().balls)).toEqual(range(1, 30));
  expect(latest()).toMatchObject({ status: 'live', liveSeq: null }); // nothing to animate yet
  events.onBall(fakeBall(31), true);
  expect(seqs(latest().balls)).toEqual(range(2, 31));
  expect(latest().liveSeq).toBe(31);
});

it('keeps the score on the page while it reconnects, also when it has to start fresh', () => {
  const { events, replay, seqs, latest } = open();
  replay(1, 30);
  events.onStatus('live');
  events.onStatus('reconnecting');
  expect(latest().status).toBe('reconnecting');
  events.onReset();
  replay(5001, 5010);
  events.onStatus('reconnecting'); // lost again in the middle of it
  expect(seqs(latest().balls)).toEqual(range(1, 30));
  replay(5011, 5030);
  events.onStatus('live');
  expect(seqs(latest().balls)).toEqual(range(5001, 5030));
});

it('keeps only the newest balls, so that a page can stay open all day', () => {
  const { events, replay, seqs, latest } = open();
  replay(1, 900);
  events.onStatus('live');
  events.onBall(fakeBall(901), true);
  expect(seqs(latest().balls)).toEqual(range(872, 901));
});
