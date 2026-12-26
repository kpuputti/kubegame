import { expect, test } from '@playwright/test';
import { LESSON_04 } from './flows';
import { collectErrors, playQuiz, seedDone, terminalOutput } from './helpers';

// Lesson 4 (Desired state): story, steps (with the live cluster view and the
// node-failure transcript), every hint, the puzzle, the quiz (fail, retry,
// pass). Screenshots go to test-results/lesson-04.

const SHOTS = 'test-results/lesson-04';

test('lesson 4: story → steps → puzzle with the editor → quiz (fail, retry, pass)', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await seedDone(page, ['01-works-on-my-laptop', '02-images-and-layers', '03-running-containers']);
  await page.getByRole('link', { name: LESSON_04.link }).click();
  await expect(page.getByText('power supply failed 03:12. replaced 07:20. uptime 5 hours')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/1-story.png` });
  await page.getByRole('button', { name: "Let's go" }).click();

  const steps = [
    'Steps or a description',
    'Your first description',
    'The loop that keeps it true',
    'When reality changes by itself',
  ];
  for (const [i, title] of steps.entries()) {
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    if (i === 2) {
      // The live view: play it and watch the Pods start.
      await page.getByRole('button', { name: 'Play simulation' }).first().click();
      await page.waitForTimeout(1500);
    }
    await page.screenshot({ path: `${SHOTS}/2-step${i + 1}.png`, fullPage: true });
    if (i < steps.length - 1) await page.getByRole('button', { name: 'Next', exact: true }).click();
  }
  await expect(page.getByRole('group', { name: /node-2 goes quiet/ })).toContainText('node-2 loses power');
  await expect(page.getByRole('group', { name: /node-2 goes quiet/ })).toContainText('Terminating');
  await page.getByRole('button', { name: 'On to the puzzle' }).click();

  await expect(page.getByRole('heading', { name: 'Three copies, kept true' })).toBeVisible();
  await page.getByRole('button', { name: 'Show a hint' }).click();
  await page.getByRole('button', { name: 'Show a bigger hint' }).click();
  await page.getByRole('button', { name: 'Show the answer' }).click();
  await expect(page.getByText('A new Pod replaces it.', { exact: false })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/3-puzzle.png` });

  await LESSON_04.solve(page);
  await expect(terminalOutput(page)).toContainText('deployment.apps/sprout-api configured');
  const solved = page.getByRole('dialog', { name: 'Puzzle solved' });
  await expect(solved).toBeVisible({ timeout: 15_000 });
  await expect(solved).toContainText('Even at 3am?');
  await page.waitForTimeout(600); // let the dialog's entrance animation finish
  await page.screenshot({ path: `${SHOTS}/4-celebration.png` });
  await page.getByRole('button', { name: 'Keep exploring' }).click();
  await page.screenshot({ path: `${SHOTS}/4-solved.png` });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.screenshot({ path: `${SHOTS}/4-solved-1920.png` });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: 'Quiz', exact: true }).click();

  await playQuiz(page, LESSON_04.quizTotal, (prompt, correct) => LESSON_04.answer(page, prompt, correct), {
    failFirst: true,
    onWrong: () => page.screenshot({ path: `${SHOTS}/5-wrong.png` }).then(() => undefined),
  });
  await page.screenshot({ path: `${SHOTS}/6-passed.png` });
  expect(errors).toEqual([]);
});
