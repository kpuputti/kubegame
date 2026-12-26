import { expect, it } from 'vitest';
import type { LessonMeta } from '../../lessons/types';
import { emptyProgress } from '../../progress/schema';
import { buildCheatSheet } from './cheatsheet';

const meta = (id: string, order: number, term: string, command: string): LessonMeta => ({
  id,
  order,
  title: id,
  summary: '',
  minutes: 5,
  prerequisites: [],
  objectives: [],
  sources: [],
  terms: [{ term, definition: `${term} definition` }],
  commands: [{ command, description: `${command} description` }],
});

const metas = [
  meta('01-a', 1, 'Pod', 'kubectl get pods'),
  meta('02-b', 2, 'Node', 'kubectl get nodes'),
  meta('03-c', 3, 'pod', 'kubectl run'),
];

it('only lists completed lessons, keeps the first definition of a term, and filters', () => {
  const progress = emptyProgress();
  progress.lessons['01-a'] = { reached: 'quiz', puzzleSolved: true, completedAt: '2026-01-01T00:00:00.000Z' };
  progress.lessons['03-c'] = { reached: 'quiz', puzzleSolved: true, completedAt: '2026-01-02T00:00:00.000Z' };
  progress.lessons['02-b'] = { reached: 'puzzle', puzzleSolved: false };

  const sheet = buildCheatSheet(metas, progress);
  expect(sheet.commands.map((c) => c.command)).toEqual(['kubectl get pods', 'kubectl run']);
  expect(sheet.terms.map((t) => `${t.term}@${t.lesson.id}`)).toEqual(['Pod@01-a']);

  expect(buildCheatSheet(metas, progress, 'RUN').commands.map((c) => c.command)).toEqual(['kubectl run']);
  expect(buildCheatSheet(metas, emptyProgress()).commands).toEqual([]);
});
