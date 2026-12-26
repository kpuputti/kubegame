// A plain-text rendering of what a learner sees in a lesson: every
// Transcript's simulator output, the puzzle's start state and the quiz
// outcomes. Lesson tests keep it as a file snapshot next to the lesson
// (`__rendered__/<id>.txt`) for reviewers, and so output changes show in diffs.

import { runCommand } from '../cli/run';
import { applyFix } from './scenario';
import { predictOutcome } from './testing';
import { buildTranscript, editLabel, waitLabel } from './transcript';
import type { PuzzleDef, QuizDef } from './types';

/** Evaluate a JS literal from lesson.mdx props (arrays and objects of strings). Test-only. */
function literal<T>(code: string): T {
  return new Function(`return (${code});`)() as T;
}

export function renderForReview(source: string, puzzle: PuzzleDef, quiz: QuizDef): string {
  const out: string[] = ['# What the learner sees (simulator output)', ''];
  let n = 0;
  for (const m of source.matchAll(/<Transcript([\s\S]*?)\/>/g)) {
    n++;
    const props = m[1]!;
    const lines = literal<string[]>(/\blines=\{(\[[\s\S]*?\])\}/.exec(props)![1]!);
    const filesSrc = /\bfiles=\{(\{[\s\S]*?\})\}\s/.exec(props)?.[1];
    const files = filesSrc ? literal<Record<string, string>>(filesSrc) : undefined;
    out.push(`## Transcript ${n}`, '');
    for (const [name, content] of Object.entries(files ?? {}))
      out.push(`--- ${name} ---`, content.trimEnd(), '---');
    for (const e of buildTranscript(lines, files ? { files } : {})) {
      out.push(
        e.kind === 'wait'
          ? `… ${waitLabel(e.seconds)}`
          : e.kind === 'edit'
            ? `✎ ${editLabel(e)}`
            : `$ ${e.command}\n${e.output}`,
      );
    }
    out.push('');
  }

  out.push('## Puzzle start state', '');
  const state = puzzle.setup();
  for (const c of puzzle.suggestions ?? []) {
    if (!/^kubectl\s+(get|describe|logs)\b/.test(c)) continue;
    const r = runCommand(c, { state });
    out.push(`$ ${c}\n${r.output.map((o) => o.text).join('\n')}`);
  }
  if (puzzle.editor)
    out.push('', `--- editor: ${puzzle.editor.path} ---`, puzzle.editor.content.trimEnd(), '---');

  out.push('', '## Quiz outcomes', '');
  for (const q of quiz.questions) {
    if (q.kind === 'predict')
      out.push(`${q.id}: the simulation ends with option "${predictOutcome(q).option}"`);
    if (q.kind === 'fix') {
      out.push(`${q.id}: the starting ${q.mode} prints:\n${applyFix(q, q.initial).output.trimEnd()}`);
    }
  }
  return `${out.join('\n').trimEnd()}\n`;
}
