import { expect, test } from '@playwright/test';
import { LESSON_08 } from './flows';
import { collectErrors, openLessonAt, playQuiz, seedDone, terminalOutput, typeCommand } from './helpers';

// Lesson 8 (ReplicaSets and Deployments): story → steps → puzzle → quiz, plus
// the puzzle's rule. Screenshots go to test-results/lesson-08.

const SHOTS = 'test-results/lesson-08';
const DONE = [
  '01-works-on-my-laptop',
  '02-images-and-layers',
  '03-running-containers',
  '04-desired-state',
  '05-cluster-architecture',
  '06-pods',
  '07-labels-and-selectors',
];

test('lesson 8: story → steps → puzzle → quiz (fail, retry, pass)', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await seedDone(page, DONE);
  await page.getByRole('link', { name: LESSON_08.link }).click();

  await expect(page.getByText('It never came back.', { exact: false })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/1-story.png` });
  await page.getByRole('button', { name: "Let's go" }).click();

  const steps = [
    'Who replaces a Pod?',
    'Inside a ReplicaSet',
    'Owners and garbage collection',
    'Write a Deployment',
  ];
  for (const [i, title] of steps.entries()) {
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/2-step${i + 1}.png`, fullPage: true });
    if (i < steps.length - 1) await page.getByRole('button', { name: 'Next', exact: true }).click();
  }
  await expect(page.getByRole('group', { name: /web-1 still on its own/ })).toContainText(
    'pod-template-hash',
  );
  await page.getByRole('button', { name: 'On to the puzzle' }).click();

  await expect(page.getByRole('heading', { name: 'Hire a watcher' })).toBeVisible();
  await page.getByRole('button', { name: 'Show a hint' }).click();
  // Theo's draft: the template's label doesn't match the selector.
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(terminalOutput(page)).toContainText('`selector` does not match template `labels`');
  await page.screenshot({ path: `${SHOTS}/3-puzzle.png` });
  await LESSON_08.solve(page);
  await expect(page.getByRole('dialog', { name: 'Puzzle solved' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('before I finished my coffee', { exact: false })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/4-solved.png` });
  await page.getByRole('button', { name: 'Take the quiz' }).click();

  await playQuiz(page, LESSON_08.quizTotal, (prompt, correct) => LESSON_08.answer(page, prompt, correct), {
    failFirst: true,
    onWrong: async () => {
      await page.screenshot({ path: `${SHOTS}/5-wrong.png` });
    },
  });
  await page.screenshot({ path: `${SHOTS}/6-passed.png` });
  expect(errors).toEqual([]);
});

test('lesson 8 puzzle: an imperative create breaks the rule', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = collectErrors(page);
  await openLessonAt(page, '08-replicasets-and-deployments', 'puzzle', DONE);

  await typeCommand(
    page,
    'kubectl create deployment sprout-web --image=registry.sproutwise.example/sprout-web:1.0',
  );
  await expect(page.getByRole('alert')).toContainText('without a manifest');
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await LESSON_08.solve(page);
  await expect(page.getByRole('dialog', { name: 'Puzzle solved' })).toBeVisible({ timeout: 30_000 });
  expect(errors).toEqual([]);
});
