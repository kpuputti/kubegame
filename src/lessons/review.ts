// A plain-text rendering of what a learner sees in a lesson: every
// Transcript's simulator output, the puzzle's start state and the quiz
// outcomes. Lesson tests keep it as a file snapshot next to the lesson
// (`__rendered__/<id>.txt`) for reviewers, and so output changes show in diffs.

import { runCommand } from '../cli/run';
import { applyFix } from './scenario';
import { predictOutcome } from './testing';
import { editorFiles } from './puzzle';
import { findComponents } from './jsxProps';
import { dockerModel, dockerSummary } from '../ui/docker/layout';
import { buildTranscript, editLabel, playLines, startState, waitLabel, type StartSpec } from './transcript';
import type { PuzzleDef, QuizDef } from './types';

export function renderForReview(source: string, puzzle: PuzzleDef, quiz: QuizDef): string {
  const out: string[] = ['# What the learner sees (simulator output)', ''];
  let n = 0;
  for (const props of findComponents(source, 'Transcript')) {
    n++;
    const {
      lines,
      files,
      show = [],
      showFiles = true,
      ...spec
    } = props as unknown as {
      lines: string[];
      files?: Record<string, string>;
      show?: string[];
      showFiles?: boolean;
    } & StartSpec;
    const start = startState({ ...spec, ...(files ? { files } : {}) });
    out.push(`## Transcript ${n}`, '');
    const cards: [string, string][] = [
      ...show.map((f): [string, string] => [f, start.files[f] ?? '']),
      ...(showFiles ? Object.entries(files ?? {}) : []),
    ];
    for (const [name, content] of cards) out.push(`--- ${name} ---`, content.trimEnd(), '---');
    for (const e of buildTranscript(lines, { state: start })) {
      out.push(
        e.kind === 'wait'
          ? `… ${waitLabel(e.seconds)}`
          : e.kind === 'edit'
            ? `✎ ${editLabel(e)}`
            : e.kind === 'fault'
              ? `⚡ ${e.label}`
              : `$ ${e.command}\n${e.output}`,
      );
    }
    out.push('');
  }

  let v = 0;
  for (const props of findComponents(source, 'DockerView')) {
    v++;
    const {
      commands = [],
      registry,
      ...spec
    } = props as unknown as {
      commands?: string[];
      registry?: string;
    } & StartSpec;
    const state = playLines(commands, startState({ docker: true, ...spec }));
    out.push(`## DockerView ${v}`, '', dockerSummary(dockerModel(state.docker!, registry)), '');
  }

  out.push('## Puzzle start state', '');
  const state = puzzle.setup();
  for (const c of puzzle.suggestions ?? []) {
    if (!/^(kubectl\s+(get|describe|logs)|docker\s+(images|ps|logs|history)|ls|cat)\b/.test(c)) continue;
    const r = runCommand(c, { state });
    out.push(`$ ${c}\n${r.output.map((o) => o.text).join('\n')}`);
  }
  for (const f of editorFiles(puzzle)) out.push('', `--- editor: ${f.path} ---`, f.content.trimEnd(), '---');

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
