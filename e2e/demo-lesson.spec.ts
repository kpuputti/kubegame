import { expect, test, type Page } from '@playwright/test';

// M5 gate: play the throwaway demo lesson end to end. Delete with the demo lesson after M6.

const SHOTS = 'test-results/demo-lesson';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

async function answerChoice(page: Page, text: string, button = 'Check answer') {
  await page.getByRole('radio', { name: text, exact: false }).check();
  await page.getByRole('button', { name: button }).click();
}

/** Answer whichever question is showing, correctly or not. */
async function answerCurrent(page: Page, correct: boolean) {
  const prompt = (await page.getByRole('heading', { level: 2 }).textContent()) ?? '';
  if (prompt.includes('what is a node')) {
    await answerChoice(page, correct ? 'A machine in the cluster' : 'Another name for a Pod');
  } else if (prompt.includes('You delete one of them')) {
    await answerChoice(page, correct ? '3' : '2', 'Lock in and play it out');
    await expect(page.getByText('The simulation ended with')).toBeVisible({ timeout: 15_000 });
  } else if (prompt.includes('manifest is rejected')) {
    if (correct) {
      await page.locator('.cm-line', { hasText: 'app: shopp' }).click();
      await page.keyboard.press('End');
      await page.keyboard.press('Backspace');
    }
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
  } else if (prompt.includes('command has a typo')) {
    if (correct)
      await page.getByRole('textbox', { name: 'Command' }).fill('kubectl scale deployment web --replicas=5');
    await page.getByRole('button', { name: 'Run and check' }).click();
  } else {
    throw new Error(`unknown question: ${prompt}`);
  }
}

test('demo lesson: story → steps → puzzle → quiz (fail, review, retry, pass) → progress', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await page.getByRole('link', { name: /Framework demo/ }).click();

  // Story.
  await expect(page.getByText('We need the demo page up before lunch!')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/1-story.png` });
  await page.getByRole('button', { name: "Let's go" }).click();

  // Explainer steps.
  await expect(page.getByRole('heading', { name: 'A cluster at a glance' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Cluster diagram' })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/2-step1.png` });
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'Writing it down' })).toBeVisible();
  await expect(page.getByLabel('Simplified')).toBeVisible();
  await page.getByRole('button', { name: 'On to the puzzle' }).click();

  // Puzzle: every hint level, then solve with the editor.
  await expect(page.getByRole('heading', { name: 'Three copies of the demo page' })).toBeVisible();
  await page.getByRole('button', { name: 'Show a hint' }).click();
  await page.getByRole('button', { name: 'Show a bigger hint' }).click();
  await page.getByRole('button', { name: 'Show the answer' }).click();
  await expect(page.getByText('Set replicas: 3', { exact: false })).toBeVisible();
  await page.getByRole('combobox', { name: 'Speed' }).selectOption('8');
  await page.locator('.cm-line', { hasText: 'replicas: 1' }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('3');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page.getByRole('log', { name: 'Terminal output' })).toContainText(
    'deployment.apps/web created',
  );
  await expect(page.getByRole('dialog', { name: 'Puzzle solved' })).toBeVisible({ timeout: 30_000 });
  // Regression: the inactive tab panel (reasoning log) used to show under the editor.
  await expect(page.getByRole('region', { name: 'Controller reasoning log' })).toBeHidden();
  await page.screenshot({ path: `${SHOTS}/3-solved.png` });
  await page.getByRole('button', { name: 'Take the quiz' }).click();

  // Quiz attempt 1: get everything wrong, use a review link on the way.
  await expect(page.getByText('Question 1 of 4')).toBeVisible();
  await answerCurrent(page, false);
  await expect(page.getByText('Not quite.')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/4-wrong.png` });
  await page.getByRole('button', { name: 'Review: A cluster at a glance' }).click();
  await expect(page.getByRole('heading', { name: 'A cluster at a glance' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to the quiz' }).click();
  await expect(page.getByText('Question 1 of 4')).toBeVisible();
  await expect(page.getByText('Not quite.')).toBeVisible(); // the answer survived the detour
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'Next question' }).click();
    await answerCurrent(page, false);
  }
  await page.getByRole('button', { name: 'See your score' }).click();
  await expect(page.getByRole('heading', { name: 'Not quite there yet' })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/5-failed.png` });

  // Attempt 2: reshuffled; answer everything right.
  await page.getByRole('button', { name: /Try again/ }).click();
  for (let i = 0; i < 4; i++) {
    await answerCurrent(page, true);
    await expect(page.getByText(/^(Correct\.|That works\.)/).first()).toBeVisible();
    await page.getByRole('button', { name: i < 3 ? 'Next question' : 'See your score' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Lesson complete!' })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/6-passed.png` });

  // Progress survives a reload; the cheat sheet has the lesson's terms.
  await page.goto('/');
  await page.reload();
  await expect(page.getByRole('link', { name: /Framework demo \(Done\)/ })).toBeVisible();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Cheat sheet' }).click();
  await expect(page.getByText('An object that keeps a set number of identical Pods running')).toBeVisible();

  // Export, erase, import.
  await page.goto('/');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export progress' }).click();
  const file = await (await download).path();
  await page.getByRole('button', { name: 'Start over…' }).click();
  await page.getByRole('button', { name: 'Yes, erase' }).click();
  await expect(page.getByRole('link', { name: /Framework demo \(Ready\)/ })).toBeVisible();
  await page.getByLabel('Progress file to import').setInputFiles(file);
  await expect(page.getByText(/Progress imported/)).toBeVisible();
  await expect(page.getByRole('link', { name: /Framework demo \(Done\)/ })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/7-course-map.png` });

  expect(errors).toEqual([]);
});

test('demo lesson puzzle can be solved by typing in the terminal', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  // Skip ahead by importing progress that has reached the puzzle.
  await page.evaluate(() =>
    localStorage.setItem(
      'kubegame.progress',
      JSON.stringify({ version: 1, lessons: { '00-demo': { reached: 'puzzle', puzzleSolved: false } } }),
    ),
  );
  await page.goto('/#/lesson/00-demo?phase=puzzle');
  await page.reload(); // a hash change alone doesn't reload the stored progress
  await page.getByRole('combobox', { name: 'Speed' }).selectOption('8');
  const input = page.getByRole('textbox', { name: 'Terminal input' });
  await input.focus();
  // A rule forbids imperative changes: breaking it is reported.
  await page.keyboard.type('kubectl create deployment web --image=nginx:1.27 --replicas=3');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText('changed the cluster without a manifest');
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.locator('.cm-line', { hasText: 'replicas: 1' }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('3');
  await input.focus();
  await page.keyboard.type('kubectl apply -f web.yaml');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Puzzle solved' })).toBeVisible({ timeout: 30_000 });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.getByRole('button', { name: 'Keep exploring' }).click();
  await page.screenshot({ path: `${SHOTS}/puzzle-1920.png` });
  expect(errors).toEqual([]);
});
