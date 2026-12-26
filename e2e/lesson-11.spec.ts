import { expect, test } from '@playwright/test';
import { LESSON_11, LESSON_11_API_FILE, LESSON_11_SERVICES } from './flows';
import {
  collectErrors,
  openLessonAt,
  playQuiz,
  replaceEditorText,
  seedDone,
  terminalOutput,
  typeCommand,
} from './helpers';

// Lesson 11 (Launch day): story → steps → puzzle → quiz, plus the rollout-undo
// route, where the file goal waits for the file. Screenshots go to
// test-results/lesson-11.

const SHOTS = 'test-results/lesson-11';
const DONE = [
  '01-works-on-my-laptop',
  '02-images-and-layers',
  '03-running-containers',
  '04-desired-state',
  '05-cluster-architecture',
  '06-pods',
  '07-labels-and-selectors',
  '08-replicasets-and-deployments',
  '09-scaling-and-rolling-updates',
  '10-services',
];

test('lesson 11: story → steps → puzzle → quiz (fail, retry, pass)', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await seedDone(page, DONE);
  await page.getByRole('link', { name: LESSON_11.link }).click();

  await expect(page.getByText('a radio presenter is visiting at noon', { exact: false })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/1-story.png` });
  await page.getByRole('button', { name: "Let's go" }).click();

  const steps = ['Look before you touch', 'Follow the request', 'Fix it where it lives'];
  for (const [i, title] of steps.entries()) {
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/2-step${i + 1}.png`, fullPage: true });
    if (i < steps.length - 1) await page.getByRole('button', { name: 'Next', exact: true }).click();
  }
  await page.getByRole('button', { name: 'On to the puzzle' }).click();

  await expect(page.getByRole('heading', { name: 'Launch day' })).toBeVisible();
  await typeCommand(page, 'kubectl get nodes');
  await expect(terminalOutput(page)).toContainText('NotReady');
  await typeCommand(page, 'kubectl get pods -o wide');
  await expect(terminalOutput(page)).toContainText('ImagePullBackOff');
  await page.screenshot({ path: `${SHOTS}/3-puzzle.png` });
  await LESSON_11.solve(page);
  await expect(page.getByRole('dialog', { name: 'Puzzle solved' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('opened the plant list live on air', { exact: false })).toBeVisible();
  await page.waitForTimeout(600); // let the dialog's entrance animation finish
  // Regression: the longest win text in the course used to push the dialog past the window at 1280×800.
  const box = await page.getByRole('dialog', { name: 'Puzzle solved' }).boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await expect(page.getByRole('button', { name: 'Take the quiz' })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: `${SHOTS}/4-solved.png` });
  await page.getByRole('button', { name: 'Take the quiz' }).click();

  await playQuiz(page, LESSON_11.quizTotal, (prompt, correct) => LESSON_11.answer(page, prompt, correct), {
    failFirst: true,
    onWrong: async () => {
      await page.screenshot({ path: `${SHOTS}/5-wrong.png` });
    },
  });
  await page.screenshot({ path: `${SHOTS}/6-passed.png` });
  expect(errors).toEqual([]);
});

test('lesson 11 puzzle: rollout undo fixes the cluster, the file still has to say 2.0', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await openLessonAt(page, '11-launch-day', 'puzzle', DONE);
  await page.getByRole('combobox', { name: 'Speed' }).selectOption('8');

  await page.getByRole('button', { name: 'Plug node-3 back in' }).click();
  await page.getByRole('tab', { name: 'services.yaml' }).click();
  await replaceEditorText(page, LESSON_11_SERVICES);
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await typeCommand(page, 'kubectl rollout undo deployment/sprout-api');
  await typeCommand(page, 'kubectl rollout status deployment/sprout-api');
  await expect(terminalOutput(page)).toContainText('successfully rolled out', { timeout: 30_000 });
  await typeCommand(page, 'curl http://172.18.0.3:30080');
  await expect(terminalOutput(page)).toContainText('Fern: water today');
  await page.screenshot({ path: `${SHOTS}/7-undone.png` });

  // The file still says 2.1, so the puzzle isn't solved yet.
  await expect(page.getByRole('dialog', { name: 'Puzzle solved' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'sprout-api.yaml' }).click();
  await replaceEditorText(page, LESSON_11_API_FILE);
  await expect(page.getByRole('dialog', { name: 'Puzzle solved' })).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: `${SHOTS}/8-file-fixed.png` });
  expect(errors).toEqual([]);
});
