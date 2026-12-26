import { expect, test } from '@playwright/test';
import { LESSON_07 } from './flows';
import { collectErrors, openLessonAt, playQuiz, seedDone, terminalOutput, typeCommand } from './helpers';

// Lesson 7 (Labels and selectors): story → steps → puzzle → quiz, plus the
// puzzle's rule. Screenshots go to test-results/lesson-07.

const SHOTS = 'test-results/lesson-07';
const DONE = [
  '01-works-on-my-laptop',
  '02-images-and-layers',
  '03-running-containers',
  '04-desired-state',
  '05-cluster-architecture',
  '06-pods',
];

test('lesson 7: story → steps → puzzle → quiz (fail, retry, pass)', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await seedDone(page, DONE);
  await page.getByRole('link', { name: LESSON_07.link }).click();

  await expect(page.getByText('Which ones are the website?', { exact: false })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/1-story.png` });
  await page.getByRole('button', { name: "Let's go" }).click();

  const steps = [
    'Names and labels',
    'Select Pods by label',
    'Change labels',
    'How a Deployment finds its Pods',
  ];
  for (const [i, title] of steps.entries()) {
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/2-step${i + 1}.png`, fullPage: true });
    if (i < steps.length - 1) await page.getByRole('button', { name: 'Next', exact: true }).click();
  }
  await expect(page.getByRole('group', { name: /a fourth Pod appears/ })).toContainText('app=debug');
  await page.getByRole('button', { name: 'On to the puzzle' }).click();

  await expect(page.getByRole('heading', { name: 'Sort the Pods' })).toBeVisible();
  await page.getByRole('button', { name: 'Show a hint' }).click();
  await typeCommand(page, 'kubectl get pods --show-labels');
  await expect(terminalOutput(page)).toContainText('app=sprout-wbe');
  // Changing an existing label needs --overwrite.
  await typeCommand(page, 'kubectl label pod web-2 app=sprout-web');
  await expect(terminalOutput(page)).toContainText("'app' already has a value (sprout-wbe)");
  await page.screenshot({ path: `${SHOTS}/3-puzzle.png` });
  await LESSON_07.solve(page);
  await expect(page.getByRole('dialog', { name: 'Puzzle solved' })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('web-old was running the API all along', { exact: false })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/4-solved.png` });
  await page.getByRole('button', { name: 'Take the quiz' }).click();

  await playQuiz(page, LESSON_07.quizTotal, (prompt, correct) => LESSON_07.answer(page, prompt, correct), {
    failFirst: true,
    onWrong: async () => {
      await page.screenshot({ path: `${SHOTS}/5-wrong.png` });
    },
  });
  await page.screenshot({ path: `${SHOTS}/6-passed.png` });
  expect(errors).toEqual([]);
});

test('lesson 7 puzzle: deleting a Pod breaks the rule; a selector must match exactly', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = collectErrors(page);
  await openLessonAt(page, '07-labels-and-selectors', 'puzzle', DONE);

  await typeCommand(page, 'kubectl delete pod web-old');
  await expect(page.getByRole('alert')).toContainText('created or deleted a Pod');
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);

  // Before relabelling, app=sprout-web selects the wrong Pod: the list goal stays open.
  await typeCommand(page, 'kubectl get pods -l app=sprout-web');
  await expect(terminalOutput(page)).toContainText('web-old');
  await expect(
    page.getByRole('listitem').filter({ hasText: /List exactly the website's Pods.*\(done\)/ }),
  ).toHaveCount(0);
  await LESSON_07.solve(page);
  await expect(page.getByRole('dialog', { name: 'Puzzle solved' })).toBeVisible({ timeout: 10_000 });
  expect(errors).toEqual([]);
});
