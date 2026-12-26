/// <reference types="vitest/config" />
import mdx from '@mdx-js/rollup';
import remarkGfm from 'remark-gfm';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// BASE_PATH lets the static build live under a sub-path (e.g. GitHub Pages:
// BASE_PATH=/kubegame/ pnpm build). Routing is hash-based, so no server
// rewrites are needed.
const base = process.env.BASE_PATH ?? '/';

// MDX, except `?raw` imports of .mdx files (lesson tests read the source text).
function mdxPlugin(): Plugin {
  const plugin = mdx({ providerImportSource: undefined, remarkPlugins: [remarkGfm] }) as Plugin;
  const transform = plugin.transform as (this: unknown, code: string, id: string) => unknown;
  return {
    ...plugin,
    enforce: 'pre',
    transform(code, id) {
      if (/[?&]raw\b/.test(id)) return null;
      return transform.call(this, code, id) as ReturnType<
        Extract<Plugin['transform'], (...a: never[]) => unknown>
      >;
    },
  };
}

export default defineConfig({
  base,
  build: {
    rolldownOptions: {
      output: {
        // Keep big libraries in their own cacheable chunks.
        codeSplitting: {
          groups: [
            {
              name: 'codemirror',
              test: /node_modules[\\/](@codemirror|@lezer|codemirror|crelt|style-mod|w3c-keyname)/,
            },
            { name: 'motion', test: /node_modules[\\/](motion|framer-motion|motion-dom|motion-utils)/ },
          ],
        },
      },
    },
  },
  plugins: [mdxPlugin(), react({ include: /\.(mdx|tsx?)$/ })],
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
    // CSS is skipped in tests, except the theme tokens (the contrast test reads them).
    css: { include: [/tokens\.css/] },
    coverage: {
      provider: 'v8',
      include: ['src/sim/**/*.ts', 'src/cli/**/*.ts'],
      exclude: ['**/*.test.ts', '**/index.ts', '**/types.ts'],
    },
  },
});
