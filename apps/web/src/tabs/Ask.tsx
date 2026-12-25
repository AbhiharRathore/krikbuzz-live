import { Fragment, useEffect } from 'react';
import { LONGEST, questions, useQuestions } from '../live/ask';
import { useLive } from '../live/store';
import { useVoice, voice } from '../live/voice';
import { Behind } from '../parts/Behind';
import { Log } from '../parts/Log';
import { Microphone } from '../parts/Microphone';
import { WriteBox } from '../parts/WriteBox';

const EXAMPLES = [
  ['Best bowler?', 'Who is the best bowler?'],
  ['Last over?', 'What happened in the last over?'],
  ['How many sixes?', 'How many sixes have been hit?'],
] as const;

export function Ask() {
  const asked = useQuestions((state) => state.asked);
  const draft = useQuestions((state) => state.draft);
  const isOffline = useLive((state) => state.isOffline);
  const isListening = useVoice((state) => state.doing === 'listening');
  const problem = useVoice((state) => state.problem);
  useEffect(() => questions.watch(), []);

  return (
    <>
      <Log label="Questions and answers" newestOfMine={asked.length}>
        {asked.length === 0 && (
          <p className="muted">
            Ask anything about this match. The answers come only from its balls. Some questions go
            to an AI by Google, so don&apos;t write anything private.
            {voice.isSupported &&
              ' If you ask by voice, the company behind your browser turns the sound into text.'}
          </p>
        )}
        <ol>
          {asked.map(({ question, answer, sources }, i) => (
            <Fragment key={i}>
              <li className="me" dir="auto">
                {question}
              </li>
              <li>
                {answer ?? 'Checking the balls…'}
                {sources.length > 0 && <Behind sources={sources} />}
              </li>
            </Fragment>
          ))}
        </ol>
      </Log>
      <div className="examples">
        {EXAMPLES.map(([name, question]) => (
          <button
            key={name}
            type="button"
            className="link"
            aria-disabled={isOffline}
            onClick={() => !isOffline && void questions.ask(question)}
          >
            {name}
          </button>
        ))}
      </div>
      <WriteBox
        label="Your question about this match"
        hint={isListening ? 'Listening…' : 'Ask about this match'}
        button="Ask"
        longest={LONGEST}
        text={draft}
        isBusy={asked.at(-1)?.answer === null}
        problem={problem}
        onWrite={questions.write}
        onSend={() => void questions.ask()}
      >
        {voice.isSupported && <Microphone />}
      </WriteBox>
    </>
  );
}
