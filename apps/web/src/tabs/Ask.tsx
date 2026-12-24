import { Fragment } from 'react';
import { sentenceFor } from '../live/api';
import { questions, useQuestions } from '../live/ask';
import { useLive } from '../live/store';
import { Log } from '../parts/Log';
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

  return (
    <>
      <Log label="Questions and answers" newestOfMine={asked.length}>
        {asked.length === 0 && (
          <p className="muted">Ask anything about this match. {sentenceFor('not_open')}</p>
        )}
        <ol>
          {asked.map(({ question, answer }, i) => (
            <Fragment key={i}>
              <li className="me" dir="auto">
                {question}
              </li>
              <li>{answer ?? 'Checking the balls…'}</li>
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
        hint="Ask about this match"
        button="Ask"
        longest={200}
        text={draft}
        isBusy={asked.at(-1)?.answer === null}
        onWrite={questions.write}
        onSend={() => void questions.ask()}
      />
    </>
  );
}
