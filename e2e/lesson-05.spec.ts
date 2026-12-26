import { expect, test } from '@playwright/test';
import { LESSON_05 } from './flows';
import { collectErrors, playQuiz, seedDone, terminalOutput, typeCommand } from './helpers';

// Lesson 5 (Cluster architecture): story → steps (control plane layer) →
// fire-drill puzzle with the "Plug node-3 back in" button → quiz.
// Screenshots go to test-results/lesson-05.

const SHOTS = 'test-results/lesson-05';

test('lesson 5: story → steps → fire drill with the control plane layer → quiz (fail, retry, pass)', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await seedDone(page, [
    '01-works-on-my-laptop',
    '02-images-and-layers',
    '03-running-containers',
    '04-desired-state',
  ]);
  await page.getByRole('link', { name: LESSON_05.link }).click();
  await expect(page.getByText('still serving Sproutwise alone. uptime 2 days')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/1-story.png` });
  await page.getByRole('button', { name: "Let's go" }).click();

  const steps = ['Two kinds of machine', 'Who does what', 'One command, step by step', 'When a part fails'];
  for (const [i, title] of steps.entries()) {
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    if (i === 1)
      await expect(page.getByText('kubegame-control-plane   Ready    control-plane')).toBeVisible();
    if (i === 2) {
      await page.getByRole('button', { name: 'Play simulation' }).first().click();
      await page.waitForTimeout(1500);
      // The layer waits on step 1 until the learner moves it on.
      const layer = page.getByRole('region', { name: 'Control plane' });
      await expect(layer.getByText(/^Step 1 of/)).toBeVisible();
      await layer.getByRole('button', { name: 'Next step →' }).click();
      await expect(layer.getByText(/^Step 2 of/)).toBeVisible();
    }
    await page.screenshot({ path: `${SHOTS}/2-step${i + 1}.png`, fullPage: true });
    if (i < steps.length - 1) await page.getByRole('button', { name: 'Next', exact: true }).click();
  }
  await page.getByRole('button', { name: 'On to the puzzle' }).click();

  await expect(page.getByRole('heading', { name: 'Fire drill' })).toBeVisible();
  // The control plane layer follows the last command.
  await page.getByRole('checkbox', { name: 'Control plane' }).check();
  await typeCommand(page, 'kubectl get nodes');
  await expect(terminalOutput(page)).toContainText('NotReady');
  await page.screenshot({ path: `${SHOTS}/3-puzzle-control-plane.png` });
  // Deleting a Pod by hand breaks the rule.
  await typeCommand(page, 'kubectl delete pod sprout-api-869c5749bf-qjfn9');
  await expect(page.getByRole('alert')).toContainText('You deleted a Pod by hand');
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await LESSON_05.solve(page);
  const solved = page.getByRole('dialog', { name: 'Puzzle solved' });
  await expect(solved).toBeVisible({ timeout: 30_000 });
  await expect(solved).toContainText('Tomorrow the real sprout-api moves in.');
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${SHOTS}/4-solved.png` });
  await page.getByRole('button', { name: 'Keep exploring' }).click();
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.screenshot({ path: `${SHOTS}/4-solved-1920.png` });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: 'Quiz', exact: true }).click();

  await playQuiz(page, LESSON_05.quizTotal, (prompt, correct) => LESSON_05.answer(page, prompt, correct), {
    failFirst: true,
    onWrong: () => page.screenshot({ path: `${SHOTS}/5-wrong.png` }).then(() => undefined),
  });
  await page.screenshot({ path: `${SHOTS}/6-passed.png` });
  expect(errors).toEqual([]);
});
