import { expect, test, type Page } from '@playwright/test';
import {
  answerChoice,
  answerPredict,
  collectErrors,
  openLessonAt,
  playQuiz,
  replaceEditorText,
  seedDone,
  terminalOutput,
  typeCommand,
} from './helpers';

// Lesson 2 (Images and layers): steps, the puzzle solved with the two file
// editors and the terminal, and the quiz. Screenshots go to test-results/lesson-02.

const SHOTS = 'test-results/lesson-02';
const PUSHED = 'registry.sproutwise.example/sprout-api:1.1';

const DOCKERFILE = `FROM node:24-alpine
WORKDIR /app
COPY package.json .
RUN npm install --omit=dev
COPY server.js .
EXPOSE 8080
CMD ["node", "server.js"]
`;

async function answer(page: Page, prompt: string, correct: boolean) {
  if (prompt.includes('Which Dockerfile instruction')) {
    await answerChoice(page, correct ? 'CMD' : 'RUN');
  } else if (prompt.includes('to "1.1.0" in package.json')) {
    await answerPredict(page, correct ? 'and every step after it' : 'Only COPY server.js .');
  } else if (prompt.includes("Theo's Dockerfile has COPY . .")) {
    await answerPredict(page, correct ? 'and then npm install too' : 'None');
  } else if (prompt.includes('What does docker tag')) {
    await answerChoice(page, correct ? 'Adds a second name' : 'Uploads the image');
  } else if (prompt.includes('Fix the command')) {
    if (correct) await page.getByRole('textbox', { name: 'Command' }).fill(`docker push ${PUSHED}`);
    await page.getByRole('button', { name: 'Run and check' }).click();
  } else {
    throw new Error(`unknown question: ${prompt}`);
  }
}

test('lesson 2: story → steps → puzzle with two editors → quiz (fail, retry, pass)', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  // Lesson 2 needs lesson 1: start from stored progress with lesson 1 done.
  await seedDone(page, ['01-works-on-my-laptop']);
  await page.getByRole('link', { name: /Lesson 2: Images and layers/ }).click();
  await page.screenshot({ path: `${SHOTS}/1-story.png` });
  await page.getByRole('button', { name: "Let's go" }).click();

  const steps = [
    'A recipe for an image',
    'Images are made of layers',
    'The build cache',
    'Names, tags and registries',
  ];
  for (const [i, title] of steps.entries()) {
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/2-step${i + 1}.png`, fullPage: true });
    if (i < steps.length - 1) await page.getByRole('button', { name: 'Next', exact: true }).click();
  }
  await page.getByRole('button', { name: 'On to the puzzle' }).click();

  await expect(page.getByRole('heading', { name: 'Stop reinstalling everything' })).toBeVisible();
  await expect(page.getByRole('img', { name: /theos-laptop/ })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/3-puzzle.png` });

  await replaceEditorText(page, DOCKERFILE, 'Editor for Dockerfile');
  await typeCommand(page, 'docker build -t sprout-api:1.0 .');
  await expect(terminalOutput(page)).toContainText('naming to docker.io/library/sprout-api:1.0', {
    timeout: 10_000,
  });

  await page.getByRole('tab', { name: 'server.js' }).click();
  await replaceEditorText(
    page,
    SERVER_JS.replace("const VERSION = '1.0';", "const VERSION = '1.1';"),
    'Editor for server.js',
  );
  await typeCommand(page, 'docker build -t sprout-api:1.1 .');
  await expect(terminalOutput(page)).toContainText('CACHED [4/5] RUN npm install --omit=dev', {
    timeout: 10_000,
  });
  // Regression: font ligatures drew BuildKit's "=>" as an arrow in the terminal and editors.
  for (const el of [terminalOutput(page), page.getByRole('textbox', { name: 'Editor for server.js' })]) {
    expect(
      await el.evaluate((e) => e.ownerDocument.defaultView!.getComputedStyle(e).fontVariantLigatures),
    ).toBe('no-contextual');
  }
  await typeCommand(page, `docker tag sprout-api:1.1 ${PUSHED}`);
  await typeCommand(page, `docker push ${PUSHED}`);

  const solved = page.getByRole('dialog', { name: 'Puzzle solved' });
  await expect(solved).toBeVisible({ timeout: 10_000 });
  await expect(solved).toContainText('CACHED');
  await page.waitForTimeout(600); // let the dialog's entrance animation finish
  await page.screenshot({ path: `${SHOTS}/4-celebration.png` });
  await page.getByRole('button', { name: 'Keep exploring' }).click();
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

test('lesson 2 puzzle: moving npm install above COPY . . does not pass', async ({ page }) => {
  const errors = collectErrors(page);
  await openLessonAt(page, '02-images-and-layers', 'puzzle', ['01-works-on-my-laptop']);
  await replaceEditorText(
    page,
    'FROM node:24-alpine\nWORKDIR /app\nRUN npm install --omit=dev\nCOPY . .\nEXPOSE 8080\nCMD ["node", "server.js"]\n',
    'Editor for Dockerfile',
  );
  await typeCommand(page, 'docker build -t sprout-api:1.1 .');
  await expect(terminalOutput(page)).toContainText('naming to docker.io/library/sprout-api:1.1', {
    timeout: 10_000,
  });
  await page.waitForTimeout(500);
  const goals = page.getByRole('region', { name: 'Goals' });
  await expect(goals.getByRole('listitem').filter({ hasText: 'installs' })).toContainText('(not yet)');
  await expect(goals).toContainText('0/4');
  expect(errors).toEqual([]);
});

/** server.js as the puzzle starts it (src/content/world.ts). */
const SERVER_JS = `const express = require('express');

const VERSION = '1.0';
const port = process.env.PORT || 8080;
const app = express();

app.get('/', (req, res) => {
  res.json({ status: 'ok', plants: 3 });
});

console.log(\`sprout-api \${VERSION} starting\`);
console.log('loaded 3 watering schedules');
app.listen(port, () => console.log(\`listening on port \${port}\`));
`;
