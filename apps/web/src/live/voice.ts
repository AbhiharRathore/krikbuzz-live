import { createState, useStore } from './state';

/** The names in the match are Indian, and so are most of the fans. */
const LANGUAGE = 'en-IN';

/** What is used of the browser's SpeechRecognition. TypeScript does not know it yet. */
export interface Recognition {
  lang: string;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}

interface Browser {
  Recognition: new () => Recognition;
  speech: SpeechSynthesis;
}

export interface VoiceState {
  doing: 'nothing' | 'listening' | 'reading';
  /** Why the last try to listen failed. */
  problem: string | null;
}

const PROBLEMS: Record<string, string> = {
  'not-allowed': 'The microphone is blocked. Allow it in the browser, or type your question.',
  'audio-capture': 'There is no microphone. Please type your question.',
  'no-speech': "I didn't hear anything. Tap the microphone and try again.",
};
const OTHER_PROBLEM = "Voice doesn't work here right now. Please type your question.";

/** Listens and reads aloud, one at a time. Null is a browser that cannot do both. */
export function createVoice(browser: Browser | null) {
  const { getState, update, subscribe } = createState<VoiceState>({
    ...{ doing: 'nothing', problem: null },
  });
  /** What is going on now. Whatever an earlier one still reports is ignored. */
  let ears: Recognition | null = null;
  let words: SpeechSynthesisUtterance | null = null;

  function stop(): void {
    const old = ears;
    ears = words = null;
    old?.abort();
    browser?.speech.cancel();
    update({ doing: 'nothing', problem: null });
  }

  /** Listens until the fan pauses. `onText` gets the whole text again whenever it changes. */
  function listen(onText: (text: string) => void): void {
    if (!browser) return;
    stop();
    const mine = (ears = new browser.Recognition());
    mine.lang = LANGUAGE;
    mine.interimResults = true;
    mine.onresult = ({ results }) => {
      const parts = Array.from(results, (guesses) => guesses[0]!.transcript);
      const text = parts.join('').trim();
      if (ears === mine && text) onText(text);
    };
    mine.onerror = ({ error }) => {
      if (ears === mine) update({ problem: PROBLEMS[error] ?? OTHER_PROBLEM });
    };
    mine.onend = () => {
      if (ears === mine) update({ doing: 'nothing' });
    };
    mine.start();
    update({ doing: 'listening' });
  }

  function read(text: string): void {
    if (!browser || getState().doing === 'listening') return; // the fan is speaking
    stop();
    const mine = (words = new SpeechSynthesisUtterance(text));
    const now = (doing: VoiceState['doing']) => () => void (words === mine && update({ doing }));
    mine.lang = LANGUAGE;
    mine.onstart = now('reading');
    mine.onend = mine.onerror = now('nothing');
    browser.speech.speak(mine);
  }

  return { getState, subscribe, isSupported: browser !== null, listen, read, stop };
}

/** Chrome and Safari still use the older name. Firefox cannot listen at all. */
function findBrowser(): Browser | null {
  const names = globalThis as {
    [name in 'SpeechRecognition' | 'webkitSpeechRecognition']?: Browser['Recognition'];
  };
  const Recognition = names.SpeechRecognition ?? names.webkitSpeechRecognition;
  return Recognition && 'speechSynthesis' in globalThis
    ? { Recognition, speech: speechSynthesis }
    : null;
}

export type Voice = ReturnType<typeof createVoice>;
export const voice = createVoice(findBrowser());
export const useVoice = <T>(pick: (state: VoiceState) => T): T => useStore(voice, pick);
