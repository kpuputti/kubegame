import { expect, test } from '@playwright/test';
import {
  LESSON_01,
  LESSON_02,
  LESSON_03,
  LESSON_04,
  LESSON_05,
  LESSON_06,
  LESSON_07,
  LESSON_08,
  LESSON_09,
  LESSON_10,
  LESSON_11,
  playLesson,
} from './flows';
import { collectErrors } from './helpers';

// Milestone gates: the lessons in course order from a fresh profile (M7:
// lessons 1→3, M8: 1→6, and so on as lessons are added). Each lesson
// unlocks the next; progress survives a reload.

const COURSE = [
  LESSON_01,
  LESSON_02,
  LESSON_03,
  LESSON_04,
  LESSON_05,
  LESSON_06,
  LESSON_07,
  LESSON_08,
  LESSON_09,
  LESSON_10,
  LESSON_11,
];

test(`lessons 1 → ${COURSE.length} in sequence from a fresh profile`, async ({ page }) => {
  test.setTimeout(120_000 * COURSE.length);
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByRole('link', { name: LESSON_01.link })).toBeVisible();

  for (const [i, flow] of COURSE.entries()) {
    // The next lesson is locked until this one is done.
    const next = COURSE[i + 1];
    if (next) {
      // On the map it's not a link, and its URL shows the locked page.
      const item = page.getByRole('listitem').filter({ has: page.getByText(next.title, { exact: true }) });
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
  for (const flow of COURSE) {
    await expect(
      page.getByRole('link', { name: new RegExp(`${flow.link.source} \\(Done\\)`) }),
    ).toBeVisible();
  }
  await page.screenshot({ path: 'test-results/course/course-done.png', fullPage: true });
  expect(errors).toEqual([]);
});
