import * as server from './api';
import { codeOf, sentenceFor } from './api';
import { createState, useStore } from './state';

interface Asked {
  question: string;
  /** Null while the server looks for it. If there is none, this says why. */
  answer: string | null;
}

interface AskState {
  /** The oldest first. */
  asked: Asked[];
  /** What is in the box. */
  draft: string;
}

/** Questions about the match, one at a time. */
export function createAsk({ api }: { api: Pick<typeof server, 'askMatch'> }) {
  const { getState, update, subscribe } = createState<AskState>({ asked: [], draft: '' });

  /** Asks an example, or else what is in the box. */
  async function ask(example?: string): Promise<void> {
    const { asked, draft } = getState();
    const question = (example ?? draft).trim();
    if (!question || asked.at(-1)?.answer === null) return;
    const mine: Asked = { question, answer: null };
    update({ asked: [...asked, mine], draft: example ? draft : '' });
    const answer = await api.askMatch(question).catch((err) => sentenceFor(codeOf(err)));
    update({ asked: [...asked, { question, answer }] });
  }

  return { getState, subscribe, ask, write: (draft: string) => update({ draft }) };
}

export const questions = createAsk({ api: server });
export const useQuestions = <T>(pick: (state: AskState) => T): T => useStore(questions, pick);
