import { expect, test } from '@playwright/test';
import { LESSON_09 } from './flows';
import { collectErrors, openLessonAt, playQuiz, seedDone, terminalOutput, typeCommand } from './helpers';

// Lesson 9 (Scaling and rolling updates): story → steps → puzzle → quiz, plus
// the puzzle's rule. Screenshots go to test-results/lesson-09.

const SHOTS = 'test-results/lesson-09';
const DONE = [
  '01-works-on-my-laptop',
  '02-images-and-layers',
  '03-running-containers',
  '04-desired-state',
  '05-cluster-architecture',
  '06-pods',
  '07-labels-and-selectors',
  '08-replicasets-and-deployments',
];

test('lesson 9: story → steps → puzzle → quiz (fail, retry, pass)', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await seedDone(page, DONE);
  await page.getByRole('link', { name: LESSON_09.link }).click();

  await expect(page.getByText('Signups are pouring in!', { exact: false })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/1-story.png` });
  await page.getByRole('button', { name: "Let's go" }).click();

  const steps = ['More copies', 'Ship a new version', 'How fast: maxSurge and maxUnavailable', 'Roll back'];
  for (const [i, title] of steps.entries()) {
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/2-step${i + 1}.png`, fullPage: true });
    if (i < steps.length - 1) await page.getByRole('button', { name: 'Next', exact: true }).click();
  }
  await expect(page.getByRole('group', { name: /It comes back as revision 3/ })).toContainText('rolled back');
  await page.getByRole('button', { name: 'On to the puzzle' }).click();

  await expect(page.getByRole('heading', { name: 'Newsletter day' })).toBeVisible();
  await page.getByRole('button', { name: 'Show a hint' }).click();
  await typeCommand(page, 'kubectl get pods');
  await expect(terminalOutput(page)).toContainText('ImagePullBackOff');
  await page.screenshot({ path: `${SHOTS}/3-puzzle.png` });
  await LESSON_09.solve(page);
  await expect(page.getByRole('dialog', { name: 'Puzzle solved' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('No more v.', { exact: false })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/4-solved.png` });
  await page.getByRole('button', { name: 'Take the quiz' }).click();

  await playQuiz(page, LESSON_09.quizTotal, (prompt, correct) => LESSON_09.answer(page, prompt, correct), {
    failFirst: true,
    onWrong: async () => {
      await page.screenshot({ path: `${SHOTS}/5-wrong.png` });
    },
  });
  await page.screenshot({ path: `${SHOTS}/6-passed.png` });
  expect(errors).toEqual([]);
});

test('lesson 9 puzzle: deleting the stuck Pod breaks the rule', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = collectErrors(page);
  await openLessonAt(page, '09-scaling-and-rolling-updates', 'puzzle', DONE);

  await typeCommand(page, 'kubectl delete pod sprout-api-5bff54fb95-2mbkj');
  await expect(page.getByRole('alert')).toContainText('deleted part of sprout-api by hand');
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await LESSON_09.solve(page);
  await expect(page.getByRole('dialog', { name: 'Puzzle solved' })).toBeVisible({ timeout: 30_000 });
  expect(errors).toEqual([]);
});
