import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: [
      'app/src/**/*.test.ts',
      'tools/**/*.test.ts',
      'sync-server/**/*.test.mjs',
    ],
  },
})
