import * as server from './api';
import { codeOf, reasonFor } from './api';
import { type Fan, fan } from './fan';
import { createState, useStore } from './state';

interface Asked {
  question: string;
  /** Null while the server looks for it. If there is none, this says why. */
  answer: string | null;
  /** The balls that the numbers in the answer come from. */
  sources: number[];
}

interface AskState {
  /** The oldest first. */
  asked: Asked[];
  /** What is in the box. */
  draft: string;
}

interface AskOptions {
  api: Pick<typeof server, 'askMatch'>;
  fan: Pick<Fan, 'getState' | 'login' | 'logOut'>;
}

/** Questions about the match, one at a time. */
export function createAsk({ api, fan }: AskOptions) {
  const { getState, update, subscribe } = createState<AskState>({ asked: [], draft: '' });

  /** Asks an example, or else what is in the box. Without a login, that comes first. */
  async function ask(example?: string): Promise<void> {
    const { asked, draft } = getState();
    const question = (example ?? draft).trim();
    if (!question || asked.at(-1)?.answer === null) return;
    const session = fan.getState().session ?? (await fan.login());
    if (!session) return;
    const show = (answer: string | null, sources: number[] = []) =>
      update({ asked: [...asked, { question, answer, sources }] });
    show(null);
    if (!example) update({ draft: '' });
    try {
      const { answer, sources } = await api.askMatch(session.token, question);
      show(answer, sources);
    } catch (err) {
      if (codeOf(err) !== 'unauthorized') return show(reasonFor(err));
      fan.logOut();
      update({ asked, draft: example ? draft : question });
      return ask(example);
    }
  }

  return { getState, subscribe, ask, write: (draft: string) => update({ draft }) };
}

export const questions = createAsk({ api: server, fan });
export const useQuestions = <T>(pick: (state: AskState) => T): T => useStore(questions, pick);
