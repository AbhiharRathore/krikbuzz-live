import type { InningsSummary } from '@krikbuzz/shared/types';
import { Behind } from './Behind';

/** What an innings was about, and three things to remember. */
export function Summary({ title, text, highlights, source }: InningsSummary & { title: string }) {
  return (
    <section className="summary">
      <h2>{title}</h2>
      <p>{text}</p>
      <ul>
        {highlights.map(({ text, sources }) => (
          <li key={text}>
            {text}
            <Behind sources={sources} />
          </li>
        ))}
      </ul>
      {source === 'ai' && (
        <p className="small">Written by AI. The names and numbers come from the recorded balls.</p>
      )}
    </section>
  );
}
