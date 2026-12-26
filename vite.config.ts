/// <reference types="vitest/config" />
import mdx from '@mdx-js/rollup';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// BASE_PATH lets the static build live under a sub-path (e.g. GitHub Pages:
// BASE_PATH=/kubegame/ pnpm build). Routing is hash-based, so no server
// rewrites are needed.
const base = process.env.BASE_PATH ?? '/';

export default defineConfig({
  base,
  plugins: [
    { enforce: 'pre', ...mdx({ providerImportSource: undefined }) },
    react({ include: /\.(mdx|tsx?)$/ }),
  ],
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/sim/**/*.ts', 'src/cli/**/*.ts'],
      exclude: ['**/*.test.ts', '**/index.ts', '**/types.ts'],
    },
  },
});
