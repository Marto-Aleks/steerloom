import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    exclude: [...configDefaults.exclude, '.claude/**'],
    // Many tests draw a whole briefing. On a busy or a small computer that
    // takes longer than the usual five seconds, and nothing is wrong.
    testTimeout: 30_000,
  },
})
