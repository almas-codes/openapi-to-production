import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // `tests/**` matches when vitest runs per package (turbo), since globs resolve from the cwd.
    include: ['packages/*/tests/**/*.test.ts', 'e2e/**/*.test.ts', 'tests/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', 'generated/**'],
  },
});
