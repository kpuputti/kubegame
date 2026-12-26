// Shared steps for lesson playthrough specs.

import { expect, type Page } from '@playwright/test';

/** Console errors and warnings, and uncaught page errors. A spec ends with `expect(errors).toEqual([])`. */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

/** Type a line into the puzzle terminal and press Enter. */
export async function typeCommand(page: Page, line: string) {
  await page.getByRole('textbox', { name: 'Terminal input' }).focus();
  await page.keyboard.type(line);
  await page.keyboard.press('Enter');
}

export function terminalOutput(page: Page) {
  return page.getByRole('log', { name: 'Terminal output' });
}

/**
 * Replace all text in the (first) manifest editor. Long lines wrap, so
 * End and arrow keys don't reliably reach a spot inside a line.
 */
export async function replaceEditorText(page: Page, text: string) {
  const editor = page.getByRole('textbox', { name: 'Manifest editor' }).first();
  await editor.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(text);
}

export async function answerChoice(page: Page, text: string) {
  await page.getByRole('radio', { name: text, exact: false }).check();
  await page.getByRole('button', { name: 'Check answer' }).click();
}

export async function answerPredict(page: Page, text: string) {
  await page.getByRole('radio', { name: text, exact: false }).check();
  await page.getByRole('button', { name: 'Lock in and play it out' }).click();
  await expect(page.getByText('The simulation ended with')).toBeVisible({ timeout: 20_000 });
}

/** Start a lesson at a later phase by seeding stored progress (fresh browser profile per test). */
export async function openLessonAt(page: Page, lessonId: string, phase: 'puzzle' | 'quiz') {
  await page.goto('/');
  await page.evaluate(
    ([id, reached]) =>
      localStorage.setItem(
        'kubegame.progress',
        JSON.stringify({ version: 1, lessons: { [id!]: { reached, puzzleSolved: reached === 'quiz' } } }),
      ),
    [lessonId, phase],
  );
  await page.goto(`/#/lesson/${lessonId}?phase=${phase}`);
  await page.reload(); // a hash change alone doesn't reload the stored progress
}

/** Play the quiz to the end: every question wrong first if `failFirst`, then all right. */
export async function playQuiz(
  page: Page,
  total: number,
  answer: (prompt: string, correct: boolean) => Promise<void>,
  opts: { failFirst?: boolean; onWrong?: () => Promise<void> } = {},
) {
  const attempt = async (correct: boolean) => {
    await expect(page.getByText(`Question 1 of ${total}`)).toBeVisible();
    for (let i = 0; i < total; i++) {
      const prompt = (await page.getByRole('heading', { level: 2 }).textContent()) ?? '';
      await answer(prompt, correct);
      if (correct) await expect(page.getByText(/^(Correct\.|That works\.)/).first()).toBeVisible();
      else {
        await expect(page.getByText('Not quite.')).toBeVisible();
        if (i === 0) await opts.onWrong?.();
      }
      await page.getByRole('button', { name: i < total - 1 ? 'Next question' : 'See your score' }).click();
    }
  };
  if (opts.failFirst) {
    await attempt(false);
    await expect(page.getByRole('heading', { name: 'Not quite there yet' })).toBeVisible();
    await page.getByRole('button', { name: /Try again/ }).click();
  }
  await attempt(true);
  await expect(page.getByRole('heading', { name: 'Lesson complete!' })).toBeVisible();
}
