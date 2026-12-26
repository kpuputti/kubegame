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
 * Replace all text in an editor: the (first) manifest editor by default, or a
 * file editor by its label ("Editor for Dockerfile"). Long lines wrap, so End
 * and arrow keys don't reliably reach a spot inside a line.
 */
export async function replaceEditorText(page: Page, text: string, name = 'Manifest editor') {
  const editor = page.getByRole('textbox', { name }).first();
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

/** A stored-progress entry for a finished lesson (to unlock lessons that need it). */
export const DONE = {
  reached: 'quiz',
  puzzleSolved: true,
  quizBest: 1,
  completedAt: '2026-01-01T00:00:00.000Z',
};

/** Store progress with the given lessons finished, then reload (fresh browser profile per test). */
export async function seedDone(page: Page, done: string[]) {
  await page.goto('/');
  await page.evaluate(
    ([ids, entry]) =>
      localStorage.setItem(
        'kubegame.progress',
        JSON.stringify({ version: 1, lessons: Object.fromEntries(ids.map((id) => [id, entry])) }),
      ),
    [done, DONE] as const,
  );
  await page.reload();
}

/** Start a lesson at a later phase by seeding stored progress; `done` lists finished prerequisites. */
export async function openLessonAt(
  page: Page,
  lessonId: string,
  phase: 'puzzle' | 'quiz',
  done: string[] = [],
) {
  await page.goto('/');
  await page.evaluate(
    ([id, reached, ids, entry]) =>
      localStorage.setItem(
        'kubegame.progress',
        JSON.stringify({
          version: 1,
          lessons: {
            ...Object.fromEntries(ids.map((d) => [d, entry])),
            [id]: { reached, puzzleSolved: reached === 'quiz' },
          },
        }),
      ),
    [lessonId, phase, done, DONE] as const,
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
