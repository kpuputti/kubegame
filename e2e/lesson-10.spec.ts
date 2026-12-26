import { expect, test } from '@playwright/test';
import { LESSON_10, LESSON_10_WEB_FILE } from './flows';
import { collectErrors, openLessonAt, playQuiz, seedDone, terminalOutput, typeCommand } from './helpers';

// Lesson 10 (Services): story → steps → puzzle → quiz, plus solving the
// puzzle from the Services file. Screenshots go to test-results/lesson-10.

const SHOTS = 'test-results/lesson-10';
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
];

const SERVICES = `apiVersion: v1
kind: Service
metadata:
  name: sprout-api
spec:
  selector:
    app: sprout-api
  ports:
    - port: 80
      targetPort: 8080
---
apiVersion: v1
kind: Service
metadata:
  name: sprout-web
spec:
  type: NodePort
  selector:
    app: sprout-web
  ports:
    - port: 80
      targetPort: 3000
      nodePort: 30080
`;

test('lesson 10: story → steps → puzzle → quiz (fail, retry, pass)', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await seedDone(page, DONE);
  await page.getByRole('link', { name: LESSON_10.link }).click();

  await expect(page.getByText('An investor wants to see Sproutwise', { exact: false })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/1-story.png` });
  await page.getByRole('button', { name: "Let's go" }).click();

  const steps = [
    "Pod addresses don't last",
    'One address for a group of Pods',
    'Find it by name',
    'Open it to the outside',
  ];
  for (const [i, title] of steps.entries()) {
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    if (i === 1) await expect(page.getByRole('img', { name: 'Cluster diagram' })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/2-step${i + 1}.png`, fullPage: true });
    if (i < steps.length - 1) await page.getByRole('button', { name: 'Next', exact: true }).click();
  }
  await page.getByRole('button', { name: 'On to the puzzle' }).click();

  await expect(page.getByRole('heading', { name: 'Investor demo' })).toBeVisible();
  await page.getByRole('button', { name: 'Show a hint' }).click();
  await typeCommand(page, 'kubectl get services');
  await expect(terminalOutput(page)).toContainText('kubernetes');
  await page.screenshot({ path: `${SHOTS}/3-puzzle.png` });
  await LESSON_10.solve(page);
  await expect(page.getByRole('dialog', { name: 'Puzzle solved' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('The investor gets the link', { exact: false })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/4-solved.png` });
  await page.getByRole('button', { name: 'Take the quiz' }).click();

  await playQuiz(page, LESSON_10.quizTotal, (prompt, correct) => LESSON_10.answer(page, prompt, correct), {
    failFirst: true,
    onWrong: async () => {
      await page.screenshot({ path: `${SHOTS}/5-wrong.png` });
    },
  });
  await page.screenshot({ path: `${SHOTS}/6-passed.png` });
  expect(errors).toEqual([]);
});

test('lesson 10 puzzle: solved from the Services file and the edited website file', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);
  await openLessonAt(page, '10-services', 'puzzle', DONE);
  await page.getByRole('combobox', { name: 'Speed' }).selectOption('8');

  await page.getByRole('tab', { name: 'services.yaml' }).click();
  const editor = page.getByRole('textbox', { name: 'Manifest editor' }).first();
  await editor.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(SERVICES);
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(terminalOutput(page)).toContainText('service/sprout-web created');

  // The website still points at the old Pod IP: the NodePort answers with its error page.
  await typeCommand(page, 'curl http://172.18.0.2:30080');
  await expect(terminalOutput(page)).toContainText("Can't reach the plant service at http://10.244.2.2:8080");
  await page.screenshot({ path: `${SHOTS}/7-error-page.png` });

  await page.getByRole('tab', { name: 'sprout-web.yaml' }).click();
  await page.getByRole('textbox', { name: 'Manifest editor' }).first().click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(LESSON_10_WEB_FILE);
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await typeCommand(page, 'kubectl rollout status deployment/sprout-web');
  await expect(terminalOutput(page)).toContainText('successfully rolled out', { timeout: 15_000 });
  await typeCommand(page, 'curl http://172.18.0.2:30080');
  await expect(page.getByRole('dialog', { name: 'Puzzle solved' })).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: `${SHOTS}/8-solved-by-file.png` });
  expect(errors).toEqual([]);
});
