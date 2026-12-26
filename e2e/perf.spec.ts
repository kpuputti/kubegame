import { expect, test, type Page } from '@playwright/test';
import { LESSON_10 } from './flows';
import { collectErrors, openLessonAt, seedDone, terminalOutput, typeCommand } from './helpers';

// M11 performance check on the production build: lesson 10's animated views
// (request dots through Services, the puzzle at 8× speed) run without long
// tasks (main-thread work over 50 ms).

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

test.describe.configure({ mode: 'serial' });

/** Durations (ms) of long tasks seen during `ms` milliseconds. */
function longTasks(page: Page, ms: number): Promise<number[]> {
  // A string expression: e2e is typed with Node's lib, whose PerformanceObserver lacks 'longtask'.
  return page.evaluate<number[]>(`new Promise((resolve) => {
    const seen = [];
    const obs = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) seen.push(Math.round(e.duration));
    });
    obs.observe({ type: 'longtask' });
    setTimeout(() => { obs.disconnect(); resolve(seen); }, ${ms});
  })`);
}

test('lesson 10: request dots in the explainer have no long tasks', async ({ page }) => {
  const errors = collectErrors(page);
  await seedDone(page, DONE);
  await page.getByRole('link', { name: LESSON_10.link }).click();
  await page.getByRole('button', { name: "Let's go" }).click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Cluster diagram' })).toBeVisible();
  // Let the first enter animations settle, then measure steady state.
  await page.waitForTimeout(1500);
  expect(await longTasks(page, 6000)).toEqual([]);
  expect(errors).toEqual([]);
});

test('lesson 10: the puzzle at 8× with Services has no long tasks', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = collectErrors(page);
  await openLessonAt(page, '10-services', 'puzzle', DONE);
  await page.getByRole('combobox', { name: 'Speed' }).selectOption('8');
  await typeCommand(page, 'kubectl expose deployment sprout-api --port=80 --target-port=8080');
  await typeCommand(
    page,
    'kubectl expose deployment sprout-web --type=NodePort --port=80 --target-port=3000',
  );
  await expect(terminalOutput(page)).toContainText('service/sprout-web exposed');
  await page.waitForTimeout(1500);
  expect(await longTasks(page, 8000)).toEqual([]);
  expect(errors).toEqual([]);
});
