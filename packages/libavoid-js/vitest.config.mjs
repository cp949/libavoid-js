import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

// browser 시험 대상. 기본은 chromium이다.
// LIBAVOID_TEST_BROWSERS=chromium,firefox,webkit 처럼 쉼표로 고른다. CI는 셋 다 돈다.
const BROWSERS = new Set(["chromium", "firefox", "webkit"]);
const browsers = (process.env.LIBAVOID_TEST_BROWSERS ?? "chromium")
  .split(",")
  .map((name) => name.trim())
  .filter(Boolean);
// 빈 값이면 browser 시험이 조용히 빠지지 않게 멈춘다.
if (browsers.length === 0) {
  throw new Error("LIBAVOID_TEST_BROWSERS is set but names no browser; use chromium, firefox or webkit, or unset it");
}
for (const name of browsers) {
  if (!BROWSERS.has(name)) throw new Error(`LIBAVOID_TEST_BROWSERS: unknown browser ${name}`);
}

export default defineConfig({
  test: {
    include: ["test/**/*.test.mjs"],
    globalSetup: ["./test/global-setup.mjs"],
    // Routing larger diagrams in wasm can take a few seconds.
    testTimeout: 30_000,
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          // Tests that need a browser (Web Worker, DOM) go here.
          exclude: ["test/browser-only/**"],
          typecheck: {
            // Type-checks typings/libavoid.d.ts via test/**/*.test-d.ts.
            enabled: true,
            include: ["test/**/*.test-d.ts"],
            tsconfig: "./tsconfig.json",
          },
        },
      },
      {
        extends: true,
        test: {
          name: "browser",
          // Tests that rely on Node APIs (fs, process, ...) go here.
          exclude: ["test/node-only/**"],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: browsers.map((browser) => ({ browser })),
          },
        },
      },
    ],
  },
});
