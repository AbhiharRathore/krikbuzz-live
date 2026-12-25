import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createVoice, type Recognition } from '../src/live/voice';

/** The part of the browser that listens, and a way to play what it hears. */
class Ears implements Recognition {
  static all: Ears[] = [];
  lang = '';
  interimResults = false;
  onresult: Recognition['onresult'] = null;
  onerror: Recognition['onerror'] = null;
  onend: Recognition['onend'] = null;
  start = vi.fn();
  abort = vi.fn();
  constructor() {
    Ears.all.push(this);
  }
  /** Chrome cuts what it hears into parts, and changes them until it is sure. */
  hear(...parts: string[]) {
    this.onresult!({ results: parts.map((transcript) => [{ transcript }]) });
  }
  fail(error: string) {
    this.onerror!({ error });
    this.onend!();
  }
}

/** One text that is read aloud. */
class Words {
  lang = '';
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly text: string) {}
}

const speech = { speak: vi.fn<(words: Words) => void>(), cancel: vi.fn() };
vi.stubGlobal('SpeechSynthesisUtterance', Words);
beforeEach(() => {
  vi.clearAllMocks();
  Ears.all = [];
});

function open() {
  const voice = createVoice({ Recognition: Ears, speech: speech as unknown as SpeechSynthesis });
  const onText = vi.fn();
  return {
    ...{ voice, onText, state: voice.getState },
    listen() {
      voice.listen(onText);
      return Ears.all.at(-1)!;
    },
    read(text: string) {
      voice.read(text);
      return speech.speak.mock.lastCall![0];
    },
  };
}

describe('listening', () => {
  it('gives every new version of the text while somebody speaks', () => {
    const { listen, onText, state } = open();
    const ears = listen();
    expect(ears).toMatchObject({ lang: 'en-IN', interimResults: true });
    expect(ears.start).toHaveBeenCalledTimes(1);
    expect(state()).toEqual({ doing: 'listening', problem: null });
    ears.hear('who');
    ears.hear('who is the', ' best bowler');
    ears.hear('who is the best bowler');
    ears.onend!();
    const said = ['who', 'who is the best bowler', 'who is the best bowler'];
    expect(onText.mock.calls).toEqual(said.map((text) => [text]));
    expect(state()).toEqual({ doing: 'nothing', problem: null });
  });

  it('never empties the box because of a silent part', () => {
    const { listen, onText } = open();
    listen().hear(' ');
    expect(onText).not.toHaveBeenCalled();
  });

  it('can be stopped, and hears nothing after that', () => {
    const { listen, onText, state, voice } = open();
    const ears = listen();
    voice.stop();
    expect(ears.abort).toHaveBeenCalled();
    expect(state().doing).toBe('nothing');
    ears.hear('too late');
    ears.fail('aborted');
    expect(onText).not.toHaveBeenCalled();
    expect(state().problem).toBeNull();
  });

  it('is not ended by an earlier try that ends late', () => {
    const { listen, state, voice } = open();
    const first = listen();
    voice.stop();
    listen();
    first.fail('aborted');
    expect(state()).toEqual({ doing: 'listening', problem: null });
  });

  it.each([
    ['not-allowed', 'microphone is blocked'],
    ['audio-capture', 'no microphone'],
    ['no-speech', "didn't hear anything"],
    ['network', 'type your question'],
    ['something-new', 'type your question'],
  ])('says what went wrong after "%s"', (error, words) => {
    const { listen, state } = open();
    listen().fail(error);
    expect(state().doing).toBe('nothing');
    expect(state().problem?.toLowerCase()).toContain(words);
    listen();
    expect(state().problem).toBeNull();
  });
});

describe('reading aloud', () => {
  it('says so while it lasts', () => {
    const { read, state } = open();
    const words = read('Kale has the most wickets: 3.');
    expect(words).toMatchObject({ text: 'Kale has the most wickets: 3.', lang: 'en-IN' });
    expect(state().doing).toBe('nothing'); // it may never start, for example without a voice
    words.onstart!();
    expect(state().doing).toBe('reading');
    words.onend!();
    expect(state().doing).toBe('nothing');
  });

  it('can be stopped, and a new text replaces the one before it', () => {
    const { read, state, voice } = open();
    const first = read('First.');
    first.onstart!();
    const second = read('Second.');
    expect(speech.cancel).toHaveBeenCalled();
    second.onstart!();
    first.onerror!(); // the browser says that the first one was cut off
    expect(state().doing).toBe('reading');
    speech.cancel.mockClear();
    voice.stop();
    expect(speech.cancel).toHaveBeenCalled();
    expect(state().doing).toBe('nothing');
    second.onstart!(); // was already on its way
    expect(state().doing).toBe('nothing');
  });

  it('never talks while the fan is speaking', () => {
    const { listen, state, voice } = open();
    listen();
    voice.read('An answer that took long.');
    expect(speech.speak).not.toHaveBeenCalled();
    expect(state().doing).toBe('listening');
  });
});

it('does nothing in a browser that cannot do it', () => {
  const voice = createVoice(null);
  expect(voice.isSupported).toBe(false);
  voice.listen(() => {});
  voice.read('An answer.');
  voice.stop();
  expect(voice.getState()).toEqual({ doing: 'nothing', problem: null });
  expect(open().voice.isSupported).toBe(true);
});
