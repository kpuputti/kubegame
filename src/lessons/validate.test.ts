import { expect, it } from 'vitest';
import { meta } from '../content/lessons/06-pods/meta';
import { puzzle } from '../content/lessons/06-pods/puzzle';
import { quiz } from '../content/lessons/06-pods/quiz';
import type { Lesson } from './types';
import { validateLesson } from './validate';

// A self-contained copy of lesson 6, so the fixture doesn't depend on its prerequisites.
const lesson: Lesson = { meta: { ...meta, prerequisites: [] }, puzzle, quiz, Content: () => null };
const steps =
  '<Step id="pod" title="A">a</Step>\n<Step id="run-and-look" title="B">b</Step>\n<Step id="phases" title="C">c</Step>\n<Step id="manifest" title="D">d</Step>';

it('accepts a well-formed lesson', () => {
  const mdx = `<Story>\n  <Line who="pebble">fan speed 100%</Line>\n</Story>\n${steps}`;
  expect(validateLesson(lesson, mdx, [lesson.meta])).toEqual([]);
});

// Regression: the story panel adds "pebble:" itself, so lesson 6 showed "pebble: pebble: …".
it('flags a Pebble line that repeats the prefix', () => {
  const mdx = `<Story>\n  <Line who="pebble">pebble: fan speed 100%</Line>\n</Story>\n${steps}`;
  expect(validateLesson(lesson, mdx, [lesson.meta])).toEqual(['a Pebble line repeats the "pebble:" prefix']);
});

it('checks puzzle actions, and that a solution only uses node faults the learner has a button for', () => {
  const mdx = `<Story>\n  <Line who="pebble">fan speed 100%</Line>\n</Story>\n${steps}`;
  const withActions: Lesson = {
    ...lesson,
    puzzle: {
      ...puzzle,
      actions: [
        { label: 'Explode', line: 'kubectl delete pod x' },
        { label: 'Later', line: '@node-down node-2', availableWhen: () => true },
      ],
      solution: [...puzzle.solution, '@node-up node-3'],
    },
  };
  expect(validateLesson(withActions, mdx, [lesson.meta])).toEqual([
    'puzzle action "Explode" must run @node-up or @node-down, not "kubectl delete pod x"',
    'puzzle action "Later" has availableWhen but no waitLabel to say what to wait for',
    'solution runs "@node-up node-3" but no puzzle action offers it',
  ]);
});
