import { expect, it } from 'vitest';
import { meta } from '../content/lessons/06-pods/meta';
import { puzzle } from '../content/lessons/06-pods/puzzle';
import { quiz } from '../content/lessons/06-pods/quiz';
import type { Lesson } from './types';
import { validateLesson } from './validate';

const lesson: Lesson = { meta, puzzle, quiz, Content: () => null };
const steps =
  '<Step id="pod" title="A">a</Step>\n<Step id="run-and-look" title="B">b</Step>\n<Step id="phases" title="C">c</Step>\n<Step id="manifest" title="D">d</Step>';

it('accepts a well-formed lesson', () => {
  const mdx = `<Story>\n  <Line who="pebble">fan speed 100%</Line>\n</Story>\n${steps}`;
  expect(validateLesson(lesson, mdx, [meta])).toEqual([]);
});

// Regression: the story panel adds "pebble:" itself, so lesson 6 showed "pebble: pebble: …".
it('flags a Pebble line that repeats the prefix', () => {
  const mdx = `<Story>\n  <Line who="pebble">pebble: fan speed 100%</Line>\n</Story>\n${steps}`;
  expect(validateLesson(lesson, mdx, [meta])).toEqual(['a Pebble line repeats the "pebble:" prefix']);
});
