import * as server from './api';
import { codeOf, reasonFor } from './api';
import { type Fan, fan } from './fan';
import { createState, useStore } from './state';
import { type Voice, voice } from './voice';

/** The server takes no longer question. */
export const LONGEST = 200;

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
  voice: Pick<Voice, 'listen' | 'read' | 'stop'>;
}

/** Questions about the match, one at a time. */
export function createAsk({ api, fan, voice }: AskOptions) {
  const { getState, update, subscribe } = createState<AskState>({ asked: [], draft: '' });
  /** What is in the box was said and not typed, so its answer is read aloud. */
  let isSpoken = false;
  let isWatched = false;

  function write(draft: string): void {
    voice.stop();
    if (!draft) isSpoken = false;
    update({ draft });
  }

  /** Writes what the fan says into the box. They can still change it, and ask it themselves. */
  function dictate(): void {
    voice.listen((text) => {
      isSpoken = true;
      update({ draft: text.slice(0, LONGEST) });
    });
  }

  /** Asks an example, or else what is in the box. Without a login, that comes first. */
  async function ask(example?: string): Promise<void> {
    const { asked, draft } = getState();
    const question = (example ?? draft).trim();
    if (!question || asked.at(-1)?.answer === null) return;
    const isAloud = !example && isSpoken;
    voice.stop();
    const session = fan.getState().session ?? (await fan.login());
    if (!session) return;
    function show(answer: string | null, sources: number[] = []): void {
      update({ asked: [...asked, { question, answer, sources }] });
      if (answer && isAloud && isWatched) voice.read(answer);
    }
    show(null);
    if (!example) write('');
    try {
      const { answer, sources } = await api.askMatch(session.token, question);
      show(answer, sources);
    } catch (err) {
      if (codeOf(err) !== 'unauthorized') return show(reasonFor(err));
      fan.logOut();
      update({ asked, draft: example ? draft : question });
      isSpoken ||= isAloud;
      return ask(example);
    }
  }

  return {
    ...{ getState, subscribe, ask, write, dictate },
    /** Listens and reads aloud only until the function it returns is called. */
    watch() {
      isWatched = true;
      return () => {
        isWatched = false;
        voice.stop();
      };
    },
  };
}

export const questions = createAsk({ api: server, fan, voice });
export const useQuestions = <T>(pick: (state: AskState) => T): T => useStore(questions, pick);
