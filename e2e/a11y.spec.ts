import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { collectErrors, openLessonAt, seedDone } from './helpers';

// Accessibility: axe (the engine behind Lighthouse's accessibility score) on
// the course map, every phase of a lesson, a busy cluster view and the cheat
// sheet, with zero violations allowed; then lesson 1 played with the keyboard
// only. Colour contrast of the theme tokens is unit-tested in
// src/ui/theme/contrast.test.ts.

const IMAGE = 'registry.sproutwise.example/sprout-reminders:1.0';
const ALL_BEFORE_10 = [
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

async function expectNoViolations(page: Page, where: string) {
  // Let entrance animations settle so axe sees final colours.
  await page.waitForTimeout(400);
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  const found = result.violations.map((v) => ({
    where,
    rule: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.slice(0, 5).map((n) => n.target.join(' ')),
  }));
  expect(found).toEqual([]);
}

test('axe finds no violations on the course map, a whole lesson, a busy cluster and the cheat sheet', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);

  await page.goto('/');
  await expect(page.getByRole('link', { name: /Lesson 1: It works on my laptop/ })).toBeVisible();
  await expectNoViolations(page, 'course map');

  await page.getByRole('link', { name: /Lesson 1: It works on my laptop/ }).click();
  await expect(page.getByRole('button', { name: "Let's go" })).toBeVisible();
  await expectNoViolations(page, 'lesson 1 story');
  await page.getByRole('button', { name: "Let's go" }).click();
  for (let step = 1; step <= 4; step++) {
    await expectNoViolations(page, `lesson 1 step ${step}`);
    await page.getByRole('button', { name: step < 4 ? 'Next' : 'On to the puzzle', exact: true }).click();
  }

  await expect(page.getByRole('heading', { name: "Run the reminders on Rosa's laptop" })).toBeVisible();
  await page.getByRole('button', { name: 'Show a hint' }).click();
  await expectNoViolations(page, 'lesson 1 puzzle');
  const input = page.getByRole('textbox', { name: 'Terminal input' });
  for (const line of [`docker run ${IMAGE}`, `docker run --name morning ${IMAGE}`, 'docker ps -a']) {
    await input.focus();
    await page.keyboard.type(line);
    await page.keyboard.press('Enter');
  }
  await expect(page.getByRole('dialog', { name: 'Puzzle solved' })).toBeVisible({ timeout: 10_000 });
  await expectNoViolations(page, 'lesson 1 puzzle solved');
  await page.getByRole('button', { name: 'Keep exploring' }).click();
  await page.getByRole('button', { name: 'Quiz', exact: true }).click();

  await expect(page.getByText('Question 1 of 5')).toBeVisible();
  await expectNoViolations(page, 'lesson 1 quiz question');
  await page.getByRole('radio', { name: 'Only the script', exact: false }).check();
  await page.getByRole('button', { name: 'Check answer' }).click();
  await expect(page.getByText('Not quite.')).toBeVisible();
  await expectNoViolations(page, 'lesson 1 quiz feedback');

  // Lesson 10: Services with request dots in the explainer, and the puzzle's
  // diagram with several Deployments and Services.
  await openLessonAt(page, '10-services', 'puzzle', ALL_BEFORE_10);
  await expect(page.getByRole('textbox', { name: 'Terminal input' })).toBeVisible();
  await expectNoViolations(page, 'lesson 10 puzzle');
  await page.goto('/#/lesson/10-services?phase=explain&step=2');
  await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible();
  await expectNoViolations(page, 'lesson 10 explainer with request dots');

  // The YAML editor, in a fix question.
  await openLessonAt(page, '10-services', 'quiz', ALL_BEFORE_10);
  await expect(page.getByText(/Question 1 of/)).toBeVisible();
  await expectNoViolations(page, 'lesson 10 quiz');

  await seedDone(page, [...ALL_BEFORE_10, '10-services', '11-launch-day']);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Cheat sheet' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expectNoViolations(page, 'cheat sheet');

  expect(errors).toEqual([]);
});

/** Press Tab until `target` has focus. */
async function tabTo(page: Page, target: Locator, max = 120) {
  for (let i = 0; i < max; i++) {
    if (await target.evaluate((el) => el === el.ownerDocument.activeElement).catch(() => false)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Tab never reached ${target.toString()}`);
}

async function tabAndPress(page: Page, target: Locator) {
  await tabTo(page, target);
  await page.keyboard.press('Enter');
}

/** Tab into a radio group, then use the arrow keys until `name` is checked. */
async function chooseWithKeys(page: Page, name: string) {
  await tabTo(
    page,
    page
      .getByRole('radio')
      .first()
      .or(page.getByRole('radio', { checked: true }))
      .first(),
  );
  const target = page.getByRole('radio', { name, exact: false });
  for (let i = 0; i < 8 && !(await target.isChecked()); i++) await page.keyboard.press('ArrowDown');
  await expect(target).toBeChecked();
}

test('lesson 1 can be played with the keyboard only', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');

  await tabAndPress(page, page.getByRole('link', { name: /Lesson 1: It works on my laptop/ }));
  await tabAndPress(page, page.getByRole('button', { name: "Let's go" }));
  for (let step = 1; step <= 4; step++) {
    await expect(page.getByText(`Step ${step} of 4`, { exact: false }).first()).toBeVisible();
    await tabAndPress(
      page,
      page.getByRole('button', { name: step < 4 ? 'Next' : 'On to the puzzle', exact: true }),
    );
  }

  await tabAndPress(page, page.getByRole('button', { name: 'Show a hint' }));
  await expect(page.getByRole('button', { name: 'Show a bigger hint' })).toBeVisible();
  await tabTo(page, page.getByRole('textbox', { name: 'Terminal input' }));
  for (const line of [`docker run ${IMAGE}`, `docker run --name morning ${IMAGE}`, 'docker ps -a']) {
    await page.keyboard.type(line);
    await page.keyboard.press('Enter');
  }
  const dialog = page.getByRole('dialog', { name: 'Puzzle solved' });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  // Focus moves into the dialog, onto its main button.
  await expect(dialog.getByRole('button').first()).toBeFocused();
  await page.keyboard.press('Enter');

  const answers: Record<string, () => Promise<void>> = {
    'What does the image contain?': () => chooseWithKeys(page, 'The script, plus the Node.js runtime'),
    'three times': () => chooseWithKeys(page, 'Three, all stopped'),
    'virtual machine': () => chooseWithKeys(page, "It's a process that shares"),
    'no Node.js installed': () => chooseWithKeys(page, 'The reminders print'),
    'Fix the command': async () => {
      await tabTo(page, page.getByRole('textbox', { name: 'Command' }));
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.type(`docker run ${IMAGE}`);
    },
  };
  for (let i = 0; i < 5; i++) {
    await expect(page.getByText(`Question ${i + 1} of 5`)).toBeVisible();
    const prompt = (await page.getByRole('heading', { level: 2 }).textContent()) ?? '';
    const key = Object.keys(answers).find((k) => prompt.includes(k));
    if (!key) throw new Error(`unknown question: ${prompt}`);
    await answers[key]!();
    await tabAndPress(
      page,
      page.getByRole('button', { name: /^(Check answer|Lock in and play it out|Run and check)$/ }),
    );
    await expect(page.getByText(/^(Correct\.|That works\.)/).first()).toBeVisible({ timeout: 20_000 });
    await tabAndPress(page, page.getByRole('button', { name: i < 4 ? 'Next question' : 'See your score' }));
  }
  await expect(page.getByRole('heading', { name: 'Lesson complete!' })).toBeVisible();
  expect(errors).toEqual([]);
});
