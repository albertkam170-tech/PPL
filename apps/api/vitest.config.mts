import { defineConfig } from 'vitest/config';
// The tests run the compiled API (npm test builds it first): Nest needs the decorator metadata that tsc writes.
export default defineConfig({ test: { include: ['test/**/*.test.ts'], globalSetup: ['test/global-setup.ts'], setupFiles: ['test/env.ts'], testTimeout: 30_000, hookTimeout: 40_000 } });
