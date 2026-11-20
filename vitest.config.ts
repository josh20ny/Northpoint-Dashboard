import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": new URL("./artifacts/northpoint-dashboard/src", import.meta.url).pathname,
    },
  },
  esbuild: {
    jsx: "automatic",
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    env: { NODE_ENV: "test", LOG_LEVEL: "silent", AUTH_PROVIDER: "disabled" },
    testTimeout: 10000,
  },
});
