import { expect, test, type Page } from '@playwright/test';
import { answerChoice, answerPredict, collectErrors, playQuiz, terminalOutput, typeCommand } from './helpers';

// Lesson 1 (It works on my laptop): the happy path from the course map to a
// passed quiz. Screenshots go to test-results/lesson-01.

const SHOTS = 'test-results/lesson-01';
const IMAGE = 'registry.sproutwise.example/sprout-reminders:1.0';

async function answer(page: Page, prompt: string, correct: boolean) {
  if (prompt.includes('What does the image contain?')) {
    await answerChoice(page, correct ? 'The script, plus the Node.js runtime' : 'Only the script');
  } else if (prompt.includes('three times')) {
    await answerPredict(page, correct ? 'Three, all stopped' : 'One: the same container');
  } else if (prompt.includes('virtual machine')) {
    await answerChoice(page, correct ? "It's a process that shares" : 'Docker compiles');
  } else if (prompt.includes('no Node.js installed')) {
    await answerPredict(page, correct ? 'The reminders print' : 'The container fails');
  } else if (prompt.includes('Fix the command')) {
    if (correct) await page.getByRole('textbox', { name: 'Command' }).fill(`docker run ${IMAGE}`);
    await page.getByRole('button', { name: 'Run and check' }).click();
  } else {
    throw new Error(`unknown question: ${prompt}`);
  }
}

test('lesson 1: story → steps → puzzle by typing → quiz (fail, retry, pass)', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await page.getByRole('link', { name: /Lesson 1: It works on my laptop/ }).click();

  await expect(page.getByText('it just said', { exact: false })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/1-story.png` });
  await page.getByRole('button', { name: "Let's go" }).click();

  const steps = [
    'A program needs more than its code',
    'A container brings its own world',
    'One image, many containers',
    'Containers are not virtual machines',
  ];
  for (const [i, title] of steps.entries()) {
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/2-step${i + 1}.png`, fullPage: true });
    if (i === 2) {
      await expect(page.getByRole('img', { name: /your machine/ })).toBeVisible();
      // Regression: lesson prose styles must not restyle the diagram's own headings.
      const heading = page.getByRole('img', { name: /your machine/ }).getByText('Images', { exact: true });
      expect(
        await heading.evaluate((el) => el.ownerDocument.defaultView!.getComputedStyle(el).fontSize),
      ).toBe('11px');
    }
    if (i < steps.length - 1) await page.getByRole('button', { name: 'Next', exact: true }).click();
  }
  await page.getByRole('button', { name: 'On to the puzzle' }).click();

  await expect(page.getByRole('heading', { name: "Run the reminders on Rosa's laptop" })).toBeVisible();
  await page.getByRole('button', { name: 'Show a hint' }).click();
  await page.getByRole('button', { name: 'Show a bigger hint' }).click();
  await page.getByRole('button', { name: 'Show the answer' }).click();
  await typeCommand(page, 'node remind.js');
  await expect(terminalOutput(page)).toContainText('node: command not found');
  await typeCommand(page, `docker run ${IMAGE}`);
  await expect(terminalOutput(page)).toContainText('fern: water today');
  await typeCommand(page, `docker run --name morning ${IMAGE}`);
  await typeCommand(page, 'docker ps -a');
  await expect(page.getByRole('dialog', { name: 'Puzzle solved' })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('dialog', { name: 'Puzzle solved' })).toContainText('It works on MY laptop!');
  await page.waitForTimeout(600); // let the dialog's entrance animation finish
  await page.screenshot({ path: `${SHOTS}/3-celebration.png` });
  await page.getByRole('button', { name: 'Keep exploring' }).click();
  await expect(page.getByRole('img', { name: /rosas-laptop/ })).toContainText('morning');
  await page.screenshot({ path: `${SHOTS}/3-solved-diagram.png` });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.screenshot({ path: `${SHOTS}/4-puzzle-1920.png` });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: 'Quiz', exact: true }).click();

  await playQuiz(page, 5, (prompt, correct) => answer(page, prompt, correct), {
    failFirst: true,
    onWrong: () => page.screenshot({ path: `${SHOTS}/5-wrong.png` }).then(() => undefined),
  });
  await page.screenshot({ path: `${SHOTS}/6-passed.png` });

  await page.goto('/');
  await expect(page.getByRole('link', { name: /Lesson 1: It works on my laptop \(Done\)/ })).toBeVisible();
  expect(errors).toEqual([]);
});
