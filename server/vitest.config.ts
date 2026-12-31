import { defineConfig } from "vitest/config";

// Each test file boots its own MongoMemoryServer; running files in parallel
// starves them and causes "interrupted at shutdown" suite failures.
export default defineConfig({
  test: { fileParallelism: false, testTimeout: 30000, hookTimeout: 120000, setupFiles: ["./tests/setup-env.ts"] },
});
