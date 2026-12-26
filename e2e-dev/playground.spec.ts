import { expect, test, type Page } from '@playwright/test';

// M4 gate: drive the playground by typing, the way a learner would.

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    // React prints its warnings with console.error in development.
    if (msg.type() === 'error' || (msg.type() === 'warning' && /React|Warning:/.test(msg.text()))) {
      errors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

async function type(page: Page, line: string): Promise<void> {
  const input = page.getByRole('textbox', { name: 'Terminal input' });
  await input.focus();
  await page.keyboard.type(line);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('log', { name: 'Terminal output' })).toContainText(line);
}

async function runFor(page: Page, simSeconds: number): Promise<void> {
  // Step the clock from the keyboard rather than waiting in real time.
  for (let i = 0; i < simSeconds; i++) await page.getByRole('button', { name: 'Step one second' }).click();
}

const diagramTitle = (page: Page) =>
  page.getByRole('img', { name: 'Cluster diagram' }).locator(':scope > title');

async function focusedLabel(page: Page): Promise<string | null> {
  return page.locator(':focus').getAttribute('aria-label');
}

const SHOTS = 'test-results/playground';

test('playground scenario works by typing, with no console errors', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/#/playground');
  const out = page.getByRole('log', { name: 'Terminal output' });

  await type(page, 'kubectl create deployment web --image=nginx:1.27 --replicas=3');
  await expect(out).toContainText('deployment.apps/web created');
  await type(page, 'kubectl scale deployment web --replicas=30');
  await expect(out).toContainText('deployment.apps/web scaled');
  await runFor(page, 25);
  await expect(diagramTitle(page)).toHaveText(/web-.*Running/);

  await type(page, 'kubectl set image deployment/web nginx=nginx:1.28');
  await expect(out).toContainText('deployment.apps/web image updated');
  await runFor(page, 60);
  await type(page, 'kubectl rollout status deployment/web');
  await expect(out).toContainText('successfully rolled out');

  await page.getByRole('button', { name: 'Kill node-2' }).click();
  await expect(page.getByRole('button', { name: 'Restore node-2' })).toBeVisible();
  await runFor(page, 60);
  await expect(diagramTitle(page)).toHaveText(/node-2 \(NotReady\)/);

  await type(page, 'kubectl expose deployment web --port=80');
  await expect(out).toContainText('service/web exposed');
  await type(page, 'kubectl get deployment web');
  // node-2's 10 pods are no longer ready, but stay bound until the 300s unreachable toleration runs out.
  await expect(out).toContainText(/web\s+20\/30/);

  // Control plane layer: shows the last command's flow and can be stepped through.
  await page.getByRole('checkbox', { name: 'Control plane' }).check();
  const layer = page.getByRole('region', { name: 'Control plane' });
  await expect(layer).toContainText('GET Deployment "web"');
  await type(page, 'kubectl scale deployment web --replicas=10');
  await expect(layer).toContainText('PATCH Deployment "web"');
  await layer.getByRole('button', { name: 'Pause' }).click();
  await layer.getByRole('button', { name: 'Next →' }).click();
  await expect(layer).toContainText('Step 2 of');

  await page.screenshot({ path: `${SHOTS}/1280x800.png` });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.screenshot({ path: `${SHOTS}/1920x1080.png` });
  await page.getByRole('checkbox', { name: 'Control plane' }).uncheck();
  await page.screenshot({ path: `${SHOTS}/1920x1080-diagram.png` });

  expect(errors).toEqual([]);
});

test('editor applies a manifest and shows validation problems', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/#/playground');
  const editor = page.getByRole('region', { name: 'Editor: web.yaml' });
  await expect(editor.getByRole('status')).toHaveText('Looks valid');
  await editor.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('log', { name: 'Terminal output' })).toContainText(
    'deployment.apps/web created',
  );

  // Break the manifest: the status and the inline lint both report it.
  const content = editor.getByRole('textbox', { name: 'Manifest editor' });
  await content.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(
    'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\nspec:\n  replicas: three\n',
  );
  await expect(editor.getByRole('status')).toContainText('problem');
  await expect(editor.locator('.cm-lintRange-error').first()).toBeVisible({ timeout: 5000 });
  expect(errors).toEqual([]);
});

test('keyboard only: run a command, play, step and toggle layers', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/#/playground');
  // The terminal has focus on load.
  await expect(page.getByRole('textbox', { name: 'Terminal input' })).toBeFocused();
  await page.keyboard.type('kubectl create deployment web --image=nginx:1.27 --replicas=3');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('log', { name: 'Terminal output' })).toContainText(
    'deployment.apps/web created',
  );

  // History and completion.
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('textbox', { name: 'Terminal input' })).toHaveValue(/create deployment web/);
  await page.keyboard.press('Control+c');
  await page.keyboard.type('kubectl get depl');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox', { name: 'Terminal input' })).toHaveValue('kubectl get deployments ');
  await page.keyboard.press('Escape');

  // Tab through to the time controls and use them.
  const play = page.getByRole('button', { name: 'Play simulation' });
  for (let i = 0; i < 20 && (await focusedLabel(page)) !== 'Play simulation'; i++) {
    await page.keyboard.press('Tab');
  }
  await expect(play).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Pause simulation' })).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Step one second' })).toBeFocused();
  await page.keyboard.press('Enter');

  const toggle = page.getByRole('checkbox', { name: 'Control plane' });
  for (let i = 0; i < 6 && (await page.locator(':focus').getAttribute('name')) !== 'control-plane'; i++) {
    await page.keyboard.press('Tab');
  }
  await expect(toggle).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.getByRole('region', { name: 'Control plane' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('steady animation with 30 pods has no long tasks over 50ms', async ({ page }) => {
  await page.goto('/#/playground');
  await type(page, 'kubectl create deployment web --image=nginx:1.27 --replicas=30');
  await type(page, 'kubectl expose deployment web --port=80');
  await runFor(page, 30);
  await page.getByRole('combobox', { name: 'Speed' }).selectOption('8');
  await page.getByRole('button', { name: 'Play simulation' }).click();
  // Let the first rush of enter animations finish, then measure steady state.
  await page.waitForTimeout(2000);
  // A string expression: this file is typed with Node's lib, whose PerformanceObserver lacks 'longtask'.
  const longTasks = await page.evaluate<number[]>(`new Promise((resolve) => {
    const seen = [];
    const obs = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) seen.push(Math.round(e.duration));
    });
    obs.observe({ type: 'longtask' });
    setTimeout(() => { obs.disconnect(); resolve(seen); }, 10000);
  })`);
  expect(longTasks).toEqual([]);
});
