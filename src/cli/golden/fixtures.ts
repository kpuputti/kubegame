// Fixture files for golden tests, loaded through Vite (no Node APIs needed).
// Test-only: don't import this from app code (it inlines every fixture).

const REAL = import.meta.glob('/fixtures/real/**/*.txt', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const APPS = import.meta.glob('/fixtures/apps/**/*', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** Raw content of fixtures/real/<path>.txt, e.g. realFixture('docker/build'). */
export function realFixture(path: string): string {
  const content = REAL[`/fixtures/real/${path}.txt`];
  if (content === undefined) throw new Error(`no fixture fixtures/real/${path}.txt`);
  return content;
}

/** Files of a sample app in fixtures/apps/<app>/, keyed by path relative to the app. */
export function appFiles(app: string): Record<string, string> {
  const prefix = `/fixtures/apps/${app}/`;
  const files: Record<string, string> = {};
  for (const [path, content] of Object.entries(APPS)) {
    if (path.startsWith(prefix)) files[path.slice(prefix.length)] = content;
  }
  if (Object.keys(files).length === 0) throw new Error(`no fixture app ${app}`);
  return files;
}
