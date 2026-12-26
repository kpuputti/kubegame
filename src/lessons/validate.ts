// Structural checks for a lesson, run by tests for every lesson (and so on
// every `pnpm verify`). Behavioural checks (running the sim) live in testing.ts.

import type { Lesson, LessonMeta, Question } from './types';

/** Step ids declared in lesson.mdx source: <Step id="..." title="...">. */
export function stepIds(mdxSource: string): string[] {
  return [...mdxSource.matchAll(/<Step\s[^>]*\bid="([^"]+)"/g)].map((m) => m[1]!);
}

export function validateMeta(meta: LessonMeta, all: readonly LessonMeta[]): string[] {
  const errors: string[] = [];
  if (!/^\d\d-[a-z0-9-]+$/.test(meta.id)) errors.push(`id "${meta.id}" should look like "06-pods"`);
  if (!meta.title.trim()) errors.push('title is empty');
  if (!meta.summary.trim()) errors.push('summary is empty');
  if (meta.objectives.length === 0) errors.push('no learning objectives');
  if (meta.sources.length === 0) errors.push('no sources');
  for (const s of meta.sources) {
    if (
      !/^https:\/\/(kubernetes\.io|docs\.docker\.com|github\.com\/opencontainers|specs\.opencontainers\.org)\//.test(
        s.url,
      ) &&
      // docs.docker.com names this the canonical definition of image references.
      s.url !== 'https://pkg.go.dev/github.com/distribution/reference'
    ) {
      errors.push(`source ${s.url} is not an official Kubernetes, Docker or OCI page`);
    }
  }
  for (const p of meta.prerequisites) {
    const dep = all.find((m) => m.id === p);
    if (!dep) errors.push(`prerequisite "${p}" does not exist`);
    else if (dep.order >= meta.order) errors.push(`prerequisite "${p}" comes after this lesson`);
  }
  if (all.filter((m) => m.order === meta.order).length > 1) errors.push(`order ${meta.order} is used twice`);
  return errors;
}

function validateQuestion(q: Question, steps: readonly string[]): string[] {
  const errors: string[] = [];
  const at = `question "${q.id}"`;
  if (!q.prompt.trim()) errors.push(`${at}: empty prompt`);
  if (q.stepRef && !steps.includes(q.stepRef)) errors.push(`${at}: stepRef "${q.stepRef}" is not a step`);
  if (q.kind === 'choice' || q.kind === 'predict') {
    const correct = q.options.filter((o) => o.correct).length;
    if (correct !== 1) errors.push(`${at}: needs exactly one correct option, has ${correct}`);
    if (q.options.length < 2) errors.push(`${at}: needs at least two options`);
    if (new Set(q.options.map((o) => o.id)).size !== q.options.length)
      errors.push(`${at}: duplicate option ids`);
    for (const o of q.options) {
      if (!o.explanation.trim()) errors.push(`${at}: option "${o.id}" has no explanation`);
    }
  }
  if (q.kind === 'fix') {
    if (!q.explanation.trim()) errors.push(`${at}: no explanation`);
    if (q.mode === 'yaml' && !q.file) errors.push(`${at}: yaml fix needs a file`);
  }
  return errors;
}

export function validateLesson(lesson: Lesson, mdxSource: string, all: readonly LessonMeta[]): string[] {
  const steps = stepIds(mdxSource);
  const errors = validateMeta(lesson.meta, all);
  if (!/<Story[\s>]/.test(mdxSource)) errors.push('lesson.mdx has no <Story>');
  // The story panel prints "pebble:" before Pebble's status lines itself.
  if (/<Line who="pebble">\s*pebble:/.test(mdxSource))
    errors.push('a Pebble line repeats the "pebble:" prefix');
  if (steps.length < 2 || steps.length > 4)
    errors.push(`lesson.mdx should have 2–4 explainer steps, has ${steps.length}`);
  if (new Set(steps).size !== steps.length) errors.push('duplicate step ids');

  const { puzzle, quiz } = lesson;
  if (puzzle.goals.length === 0) errors.push('puzzle has no goals');
  if (puzzle.hints.some((h) => !h.trim())) errors.push('puzzle has an empty hint');
  if (puzzle.solution.length === 0) errors.push('puzzle has no reference solution');
  if (puzzle.win.length === 0) errors.push('puzzle has no win lines (the small win the characters notice)');
  for (const line of puzzle.solution) {
    const m = /^@write\s+(\S+)$/.exec(line);
    if (m && !puzzle.solutionFiles?.[m[1]!])
      errors.push(`solution writes ${m[1]} but solutionFiles has no such file`);
  }
  for (const action of puzzle.actions ?? []) {
    if (!/^@node-(up|down)\s+\S+$/.test(action.line.trim()))
      errors.push(`puzzle action "${action.label}" must run @node-up or @node-down, not "${action.line}"`);
    if (action.availableWhen && !action.waitLabel?.trim())
      errors.push(
        `puzzle action "${action.label}" has availableWhen but no waitLabel to say what to wait for`,
      );
  }
  // A solution may only use the world-changing directives the learner has buttons for.
  for (const line of puzzle.solution) {
    if (
      /^@node-(up|down)\b/.test(line.trim()) &&
      !(puzzle.actions ?? []).some((a) => a.line.trim() === line.trim())
    )
      errors.push(`solution runs "${line}" but no puzzle action offers it`);
  }

  const n = quiz.questions.length;
  if (n < 3 || n > 5) errors.push(`quiz should have 3–5 questions, has ${n}`);
  if (new Set(quiz.questions.map((q) => q.id)).size !== n) errors.push('duplicate question ids');
  for (const q of quiz.questions) errors.push(...validateQuestion(q, steps));
  return errors;
}
