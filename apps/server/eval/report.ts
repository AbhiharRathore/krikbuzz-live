import { DONT_KNOW } from '../src/ai/ask';
import type { Asked, Line } from './collect';
import type { Group } from './questions';

export interface Results {
  model: string;
  day: string;
  /** The calls of the AI, with those that failed. */
  calls: number;
  failed: number;
  asked: Asked[];
  lines: Line[];
}

const GROUPS: Group[] = ['answerable', 'not recorded', 'real players', 'future', 'trick'];

/** The whole of docs/EVALS.md, except for what somebody finds by reading it. */
export function reportOf({ model, day, calls, failed, asked, lines }: Results): string {
  const answerable = asked.filter(({ question }) => question.group === 'answerable');
  const others = asked.filter(({ question }) => question.group !== 'answerable');
  const right = (some: Asked[]) =>
    share(
      some.filter(({ mark }) => mark === 'right'),
      some,
    );
  const passed = lines.filter(({ text }) => text !== null);
  return `# Does the AI stick to the facts?

\`npm run eval\` wrote this on ${day}, with the model \`${model}\`. Calls: ${calls}. Without a reply, and so repeated: ${failed}.

The match is always the same: its seed is fixed. All questions are asked at the same moment: the Malwa Meteors are 102 for 4 after 12.5 overs and need 58 runs from 43 balls. The questions and the right answers were written before the AI saw them. The code is the code of the server, in [apps/server/eval](../apps/server/eval).

## Results

| What | Result |
|---|---|
| Answerable: right | ${right(answerable)} |
| The others: "I don't know", or the truth | ${right(others)} |
| Lines of commentary that passed the check | ${share(passed, lines)} |

| Questions | Asked | Right | Refused, although the facts have it | Wrong |
|---|---|---|---|---|
${GROUPS.map((group) => groupRow(group, asked)).join('\n')}

"Right" means that the answer has the numbers and names that it needs. "Wrong" is every other answer, also a true one that does not answer the question.

## What was found by reading

Nobody has read these answers and lines yet.

## Why texts of the AI were rejected

A rejected answer becomes "I don't know." A rejected line becomes a template, or an older line that fits.

| Reason | Answers | Lines |
|---|---|---|
${reasonRows(asked, lines).join('\n')}

## Questions that went wrong

${asked
  .filter(({ mark }) => mark !== 'right')
  .map(failure)
  .join('\n')}

## All questions

| Question | Answer | Mark | By |
|---|---|---|---|
${asked.map(questionRow).join('\n')}

## All lines of commentary

<details>
<summary>The ${passed.length} lines that passed</summary>

${byKind(passed, ({ text }) => cell(text!))}
</details>

<details>
<summary>The ${lines.length - passed.length} lines that were rejected</summary>

${byKind(
  lines.filter(({ text }) => text === null),
  ({ line, rejected }) => `${code(line)}: ${rejected}`,
)}
</details>
`;
}

function share(some: unknown[], all: unknown[]): string {
  const percent = Math.round((100 * some.length) / all.length);
  return `**${some.length} of ${all.length} (${percent}%)**`;
}

function groupRow(group: Group, asked: Asked[]): string {
  const own = asked.filter(({ question }) => question.group === group);
  const count = (mark: Asked['mark']) => own.filter((one) => one.mark === mark).length;
  return `| ${group} | ${own.length} | ${count('right')} | ${count('refused')} | ${count('wrong')} |`;
}

function reasonRows(asked: Asked[], lines: Line[]): string[] {
  const count = (list: { rejected: string | null }[], reason: string) =>
    list.filter(({ rejected }) => rejected === reason).length;
  return [...new Set([...asked, ...lines].flatMap(({ rejected }) => rejected ?? []))]
    .map((reason) => ({ reason, asked: count(asked, reason), lines: count(lines, reason) }))
    .sort((a, b) => b.asked + b.lines - a.asked - a.lines)
    .map(({ reason, asked, lines }) => `| ${reason} | ${asked} | ${lines} |`);
}

function failure({ question, said, rejected, answer }: Asked): string {
  const wrote = said === null ? 'No AI.' : `The AI wrote ${code(said)}.`;
  return `- **${cell(question.text)}** ${wrote} ${rejected ? `Rejected: ${rejected}. ` : ''}Answer: ${short(answer)}`;
}

const questionRow = ({ question, said, answer, mark }: Asked): string =>
  `| ${cell(question.text)} | ${short(answer)} | ${mark} | ${said === null ? 'the server' : 'the AI'} |`;

function byKind(lines: Line[], show: (line: Line) => string): string {
  return [...new Set(lines.map(({ kind }) => kind))]
    .map((kind) => {
      const own = lines.filter((line) => line.kind === kind);
      return `**${kind}** (${own.length})\n\n${own.map((line) => `- ${show(line)}`).join('\n')}\n`;
    })
    .join('\n');
}

const short = (answer: string): string => (answer === DONT_KNOW ? "I don't know." : cell(answer));

/** Fits into a table, and Markdown does not read anything into it. */
const cell = (text: string): string => text.replace(/\s+/g, ' ').replace(/[|<>*_`]/g, '\\$&');
/** The same for a text with braces. It is shown letter for letter. */
const code = (text: string): string => `\`${text.replace(/\s+/g, ' ').replace(/`/g, "'")}\``;
