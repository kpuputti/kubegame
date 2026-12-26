import { expect, test } from '@playwright/test';

test('app shell renders and navigates without console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Course map' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Cheat sheet' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cheat sheet' })).toBeVisible();
  expect(errors).toEqual([]);
});
