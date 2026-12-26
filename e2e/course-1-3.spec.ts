import { expect, test } from '@playwright/test';
import { LESSON_01, LESSON_02, LESSON_03, playLesson } from './flows';
import { collectErrors } from './helpers';

// Milestone 7 gate: the container lessons in order from a fresh profile. Each
// lesson unlocks the next; progress survives a reload.

test('lessons 1 → 3 in sequence from a fresh profile', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByRole('link', { name: /Lesson 1: It works on my laptop/ })).toBeVisible();

  for (const [i, flow] of [LESSON_01, LESSON_02, LESSON_03].entries()) {
    // The next lesson is locked until this one is done.
    const next = [LESSON_02, LESSON_03][i];
    if (next) {
      // On the map it's not a link, and its URL shows the locked page.
      const item = page.getByRole('listitem').filter({ hasText: next.title });
      await expect(item).toContainText('Locked');
      await expect(item.getByRole('link')).toHaveCount(0);
      await page.goto(`/#/lesson/${next.id}`);
      await expect(page.getByRole('heading', { name: 'This lesson is locked' })).toBeVisible();
      await page.goto('/');
    }
    await playLesson(page, flow);
    await expect(
      page.getByRole('link', { name: new RegExp(`${flow.link.source} \\(Done\\)`) }),
    ).toBeVisible();
  }

  await page.reload();
  for (const flow of [LESSON_01, LESSON_02, LESSON_03]) {
    await expect(
      page.getByRole('link', { name: new RegExp(`${flow.link.source} \\(Done\\)`) }),
    ).toBeVisible();
  }
  await page.screenshot({ path: 'test-results/course/1-3-done.png', fullPage: true });
  expect(errors).toEqual([]);
});
