import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/live/api';
import { createAsk } from '../src/live/ask';

const api = { askMatch: vi.fn(async (question: string) => `Answer to: ${question}`) };
beforeEach(() => void vi.clearAllMocks());

describe('asking about the match', () => {
  it('shows the question at once, and the answer below it later', async () => {
    const { ask, write, getState } = createAsk({ api });
    write('  Who is the top scorer? ');
    const done = ask();
    expect(getState()).toEqual({
      ...{ draft: '', asked: [{ question: 'Who is the top scorer?', answer: null }] },
    });
    await done;
    const answer = 'Answer to: Who is the top scorer?';
    expect(getState().asked).toEqual([{ question: 'Who is the top scorer?', answer }]);
  });

  it('asks an example without touching what is in the box', async () => {
    const { ask, write, getState } = createAsk({ api });
    write('How many');
    await ask('How many sixes?');
    expect(api.askMatch).toHaveBeenCalledWith('How many sixes?');
    expect(getState().draft).toBe('How many');
  });

  it('asks one thing at a time, and never nothing', async () => {
    const { ask, write, getState } = createAsk({ api });
    write('   ');
    await ask();
    write('and then?');
    await Promise.all([ask('One?'), ask('Two?'), ask()]);
    expect(api.askMatch.mock.calls).toEqual([['One?']]);
    expect(getState().draft).toBe('and then?');
  });

  it('says why there is no answer, and never makes one up', async () => {
    const { ask, getState } = createAsk({ api });
    api.askMatch.mockRejectedValueOnce(new ApiError('not_open'));
    await ask('Who wins?');
    api.askMatch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await ask('Who wins?');
    api.askMatch.mockRejectedValueOnce(new ApiError('rate_limited', 19_400));
    await ask('Who wins?');
    expect(getState().asked.map(({ answer }) => answer)).toEqual([
      'Ask opens on Friday.',
      "That didn't work. Please try again.",
      'Slow down. Try again in 20 seconds.',
    ]);
  });
});
