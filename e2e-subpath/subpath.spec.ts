import { expect, test } from '@playwright/test';
import { LESSON_01 } from '../e2e/flows';
import { collectErrors } from '../e2e/helpers';

// The production build under /kubegame/: every asset loads from the sub-path,
// hash routes survive a reload, and a lesson puzzle runs.

const BASE = '/kubegame/';

test('the static build works from a sub-path', async ({ page }) => {
  const errors = collectErrors(page);
  const failed: string[] = [];
  const assets: string[] = [];
  page.on('requestfailed', (r) => failed.push(`${r.url()} ${r.failure()?.errorText ?? ''}`));
  page.on('response', (r) => {
    if (r.status() >= 400) failed.push(`${r.url()} ${r.status()}`);
    else assets.push(new URL(r.url()).pathname);
  });

  await page.goto(BASE);
  await expect(page.getByRole('link', { name: LESSON_01.link })).toBeVisible();
  // Scripts, styles and fonts all come from under the base path.
  expect(assets.some((p) => p.startsWith(`${BASE}assets/`) && p.endsWith('.js'))).toBe(true);
  expect(assets.some((p) => p.startsWith(`${BASE}assets/`) && p.endsWith('.css'))).toBe(true);
  expect(assets.filter((p) => !p.startsWith(BASE))).toEqual([]);

  await page.getByRole('link', { name: LESSON_01.link }).click();
  await page.getByRole('button', { name: "Let's go" }).click();
  for (let i = 0; i < LESSON_01.steps - 1; i++)
    await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('button', { name: 'On to the puzzle' }).click();
  await LESSON_01.solve(page);
  await expect(page.getByRole('dialog', { name: 'Puzzle solved' })).toBeVisible({ timeout: 15_000 });

  await page.reload();
  expect(new URL(page.url()).pathname).toBe(BASE);
  await expect(page.getByRole('heading', { name: 'It works on my laptop' })).toBeVisible();

  await page.getByRole('link', { name: 'Cheat sheet' }).click();
  await expect(page.getByRole('heading', { name: 'Cheat sheet' })).toBeVisible();
  expect(await page.evaluate('document.fonts.status')).toBe('loaded');

  expect(failed).toEqual([]);
  expect(errors).toEqual([]);
});
