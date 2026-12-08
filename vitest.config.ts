import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["tests/**/*.test.ts"],
    env: {
      NODE_ENV: "test",
      JWT_SECRET: "test-secret",
      ALLOWED_ORIGINS: "http://localhost:5173",
    },
    clearMocks: true,
  },
});
