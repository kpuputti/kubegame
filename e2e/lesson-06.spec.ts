import { expect, test, type Page } from '@playwright/test';
import {
  answerChoice,
  answerPredict,
  collectErrors,
  openLessonAt,
  playQuiz,
  replaceEditorText,
  seedDone,
  terminalOutput,
  typeCommand,
} from './helpers';

// Lesson 6 (Pods): the happy path from the course map to a passed quiz, plus
// solving the puzzle by typing only. Screenshots go to test-results/lesson-06.

const SHOTS = 'test-results/lesson-06';

const FIXED = `apiVersion: v1
kind: Pod
metadata:
  name: sprout-api
spec:
  containers:
    - name: sprout-api
      image: registry.sproutwise.example/sprout-api:1.1
      ports:
        - containerPort: 8080
`;

const NOTES_FIXED = `apiVersion: v1
kind: Pod
metadata:
  name: notes
spec:
  containers:
    - name: notes
      image: nginx:1.27
      ports:
        - containerPort: 80
`;

async function answer(page: Page, prompt: string, correct: boolean) {
  if (prompt.includes('crashy')) {
    await answerPredict(page, correct ? 'Running' : 'Failed');
  } else if (prompt.includes('Which phase is the Pod in?')) {
    await answerChoice(page, correct ? 'Pending' : 'Running');
  } else if (prompt.includes('kubectl delete pod hello')) {
    await answerPredict(page, correct ? 'No Pods at all' : 'A new hello Pod');
  } else if (prompt.includes('notes')) {
    if (correct) await replaceEditorText(page, NOTES_FIXED);
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
  } else if (prompt.includes('delete the hello Pod')) {
    if (correct) await page.getByRole('textbox', { name: 'Command' }).fill('kubectl delete pod hello');
    await page.getByRole('button', { name: 'Run and check' }).click();
  } else {
    throw new Error(`unknown question: ${prompt}`);
  }
}

test('lesson 6: story → steps → puzzle with the editor → quiz (fail, retry, pass)', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await seedDone(page, [
    '01-works-on-my-laptop',
    '02-images-and-layers',
    '03-running-containers',
    '04-desired-state',
    '05-cluster-architecture',
  ]);
  await page.getByRole('link', { name: /Lesson 6: Pods/ }).click();

  await expect(page.getByText('can sprout-api move in today?', { exact: false })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/1-story.png` });
  await page.getByRole('button', { name: "Let's go" }).click();

  const steps = [
    'A Pod wraps your containers',
    'Run a Pod and look inside',
    "When a Pod won't start",
    'Your first Pod manifest',
  ];
  for (const [i, title] of steps.entries()) {
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/2-step${i + 1}.png` });
    if (i < steps.length - 1) await page.getByRole('button', { name: 'Next', exact: true }).click();
  }
  await expect(page.getByRole('group', { name: /Applying the same manifest twice/ })).toContainText(
    'pod/hello unchanged',
  );
  await page.getByRole('button', { name: 'On to the puzzle' }).click();

  // Puzzle: every hint level, diagnose, fix in the editor, read the logs.
  await expect(page.getByRole('heading', { name: 'Get sprout-api running' })).toBeVisible();
  await page.getByRole('button', { name: 'Show a hint' }).click();
  await page.getByRole('button', { name: 'Show a bigger hint' }).click();
  await page.getByRole('button', { name: 'Show the answer' }).click();
  await expect(page.getByText('change sprot-api to sprout-api', { exact: false })).toBeVisible();
  await page.getByRole('combobox', { name: 'Speed' }).selectOption('8');
  await typeCommand(page, 'kubectl get pods');
  await expect(terminalOutput(page)).toContainText('ImagePullBackOff');
  await typeCommand(page, 'kubectl describe pod sprout-api');
  await expect(terminalOutput(page)).toContainText('sprot-api:1.1: not found');
  await page.screenshot({ path: `${SHOTS}/3-puzzle-diagnosed.png` });
  await replaceEditorText(page, FIXED);
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(terminalOutput(page)).toContainText('pod/sprout-api configured');
  await expect(page.getByRole('listitem').filter({ hasText: 'READY 1/1 (done)' })).toBeVisible({
    timeout: 30_000,
  });
  await typeCommand(page, 'kubectl logs sprout-api');
  await expect(page.getByRole('dialog', { name: 'Puzzle solved' })).toBeVisible({ timeout: 10_000 });
  await page.screenshot({ path: `${SHOTS}/4-solved.png` });
  await page.getByRole('button', { name: 'Keep exploring' }).click();
  await expect(terminalOutput(page)).toContainText('listening on port 8080');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.screenshot({ path: `${SHOTS}/5-puzzle-1920.png` });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: 'Quiz', exact: true }).click();

  await playQuiz(page, 5, (prompt, correct) => answer(page, prompt, correct), {
    failFirst: true,
    onWrong: async () => {
      await page.screenshot({ path: `${SHOTS}/6-wrong.png` });
      // A review link opens the step; coming back keeps the answer.
      await page.getByRole('button', { name: /^Review: / }).click();
      await page.getByRole('button', { name: 'Back to the quiz' }).click();
      await expect(page.getByText('Not quite.')).toBeVisible();
    },
  });
  await page.screenshot({ path: `${SHOTS}/7-passed.png` });

  // Progress survives a reload; the cheat sheet has the lesson's terms.
  await page.goto('/');
  await page.reload();
  await expect(page.getByRole('link', { name: /Lesson 6: Pods.* Done / })).toBeVisible();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Cheat sheet' }).click();
  await expect(page.getByText('The smallest thing you can create and manage in Kubernetes')).toBeVisible();

  // Export, erase, import.
  await page.goto('/');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export progress' }).click();
  const file = await (await download).path();
  await page.getByRole('button', { name: 'Start over…' }).click();
  await page.getByRole('button', { name: 'Yes, erase' }).click();
  await expect(page.getByRole('link', { name: /Lesson 6: Pods.* Done / })).toHaveCount(0);
  await page.getByLabel('Progress file to import').setInputFiles(file);
  await expect(page.getByText(/Progress imported/)).toBeVisible();
  await expect(page.getByRole('link', { name: /Lesson 6: Pods.* Done / })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/8-course-map.png` });
  expect(errors).toEqual([]);
});

test('lesson 6 puzzle can be solved by typing, and the rule catches kubectl run', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = collectErrors(page);
  await openLessonAt(page, '06-pods', 'puzzle', [
    '01-works-on-my-laptop',
    '02-images-and-layers',
    '03-running-containers',
    '04-desired-state',
    '05-cluster-architecture',
  ]);
  await page.getByRole('combobox', { name: 'Speed' }).selectOption('8');

  // Replacing the Pod by hand breaks the rule.
  await typeCommand(page, 'kubectl delete pod sprout-api');
  await typeCommand(page, 'kubectl run sprout-api --image=registry.sproutwise.example/sprout-api:1.1');
  await expect(page.getByRole('alert')).toContainText('changed the Pod without the manifest');
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);

  // Deleting and re-applying a fixed manifest is allowed.
  await typeCommand(page, 'kubectl describe pod sprout-api');
  await replaceEditorText(page, FIXED);
  await typeCommand(page, 'kubectl delete pod sprout-api');
  await typeCommand(page, 'kubectl apply -f sprout-api.yaml');
  await expect(terminalOutput(page)).toContainText('pod/sprout-api created');
  await expect(page.getByRole('listitem').filter({ hasText: 'READY 1/1 (done)' })).toBeVisible({
    timeout: 30_000,
  });
  await typeCommand(page, 'kubectl logs sprout-api');
  await expect(page.getByRole('dialog', { name: 'Puzzle solved' })).toBeVisible({ timeout: 10_000 });
  expect(errors).toEqual([]);
});
