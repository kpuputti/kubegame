import { expect, test, type Page } from '@playwright/test';
import {
  answerChoice,
  answerPredict,
  collectErrors,
  playQuiz,
  seedDone,
  terminalOutput,
  typeCommand,
} from './helpers';

// Lesson 3 (Running containers): steps, the Pebble puzzle by typing, the quiz.
// Screenshots go to test-results/lesson-03.

const SHOTS = 'test-results/lesson-03';
const API = 'registry.sproutwise.example/sprout-api:1.1';
const WEB = 'registry.sproutwise.example/sprout-web:1.0';

async function answer(page: Page, prompt: string, correct: boolean) {
  if (prompt.includes('What does curl http://localhost:8080')) {
    await answerPredict(page, correct ? 'It fails' : 'random port');
  } else if (prompt.includes('-p 8081:3000')) {
    await answerChoice(page, correct ? "machine's port 8081" : 'On both');
  } else if (prompt.includes('What does docker ps show')) {
    await answerPredict(page, correct ? 'already stopped' : 'Restarting');
  } else if (prompt.includes('Fix the command')) {
    if (correct) {
      await page
        .getByRole('textbox', { name: 'Command' })
        .fill(`docker run -d --name web -p 80:3000 -e API_URL=http://pebble:8080 ${WEB}`);
    }
    await page.getByRole('button', { name: 'Run and check' }).click();
  } else if (prompt.includes('power supply fails')) {
    await answerChoice(page, correct ? 'They stop with Pebble' : 'Docker moves them');
  } else {
    throw new Error(`unknown question: ${prompt}`);
  }
}

test('lesson 3: story → steps → Pebble puzzle by typing → quiz (fail, retry, pass)', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await seedDone(page, ['01-works-on-my-laptop', '02-images-and-layers']);
  await page.getByRole('link', { name: /Lesson 3: Running containers/ }).click();
  await page.screenshot({ path: `${SHOTS}/1-story.png` });
  await page.getByRole('button', { name: "Let's go" }).click();

  const steps = [
    'Servers keep running',
    'Publishing ports',
    'When a container stops by itself',
    'One machine, one point of failure',
  ];
  for (const [i, title] of steps.entries()) {
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/2-step${i + 1}.png`, fullPage: true });
    if (i < steps.length - 1) await page.getByRole('button', { name: 'Next' }).click();
  }
  await page.getByRole('button', { name: 'On to the puzzle' }).click();

  await expect(page.getByRole('heading', { name: 'Get Sproutwise running on Pebble' })).toBeVisible();
  await expect(page.getByRole('img', { name: /pebble/ })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/3-puzzle.png` });

  await typeCommand(page, 'docker logs web');
  await expect(terminalOutput(page)).toContainText('API_URL is not set');
  await typeCommand(page, 'docker stop api');
  await typeCommand(page, 'docker rm api web');
  await typeCommand(page, `docker run -d --name api -p 8080:8080 ${API}`);
  await typeCommand(page, `docker run -d --name web -p 80:3000 -e API_URL=http://pebble:8080 ${WEB}`);
  await typeCommand(page, 'curl http://localhost');
  await expect(terminalOutput(page)).toContainText('<h1>Your plants</h1>');

  const solved = page.getByRole('dialog', { name: 'Puzzle solved' });
  await expect(solved).toBeVisible({ timeout: 15_000 });
  await expect(solved).toContainText('There has to be a better way.');
  await page.waitForTimeout(600); // let the dialog's entrance animation finish
  await page.screenshot({ path: `${SHOTS}/4-celebration.png` });
  await page.getByRole('button', { name: 'Keep exploring' }).click();
  await expect(page.getByRole('img', { name: /pebble/ })).toContainText('web');
  await page.screenshot({ path: `${SHOTS}/4-solved.png` });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.screenshot({ path: `${SHOTS}/4-solved-1920.png` });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: 'Quiz', exact: true }).click();

  await playQuiz(page, 5, (prompt, correct) => answer(page, prompt, correct), {
    failFirst: true,
    onWrong: () => page.screenshot({ path: `${SHOTS}/5-wrong.png` }).then(() => undefined),
  });
  await page.screenshot({ path: `${SHOTS}/6-passed.png` });
  expect(errors).toEqual([]);
});
