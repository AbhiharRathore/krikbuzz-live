import { Fragment, useEffect } from 'react';
import { LONGEST, questions, useQuestions } from '../live/ask';
import { useLive } from '../live/store';
import { useVoice, voice } from '../live/voice';
import { Behind } from '../parts/Behind';
import { Log } from '../parts/Log';
import { Microphone } from '../parts/Microphone';
import { WriteBox } from '../parts/WriteBox';

const EXAMPLES = [
  ['Most runs?', 'Who has the most runs?'],
  ['Best bowler?', 'Who is the best bowler?'],
  ['Last over?', 'What happened in the last over?'],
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
          <div className="first-question">
            <h2>What do you want to know?</h2>
            <Examples isOffline={isOffline} isBig />
            <p className="muted">
              The answers come only from the balls of this match. Some questions go to an AI by
              Google{voice.isSupported && ', and your voice to the maker of your browser'}, so say
              nothing private.
            </p>
          </div>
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
      {asked.length > 0 && <Examples isOffline={isOffline} />}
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

/** Questions to tap: the whole question as long as nobody has asked, and then only a few words. */
function Examples({ isOffline, isBig }: { isOffline: boolean; isBig?: boolean }) {
  return (
    <div className={isBig ? 'examples big' : 'examples'}>
      {EXAMPLES.map(([name, question]) => (
        <button
          key={name}
          type="button"
          className={isBig ? 'outlined' : 'link'}
          aria-disabled={isOffline}
          onClick={() => !isOffline && void questions.ask(question)}
        >
          {isBig ? question : name}
        </button>
      ))}
    </div>
  );
}
