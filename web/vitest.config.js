import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

export default defineConfig({
  resolve: { alias: [{ find: "../evidence/RunRecord", replacement: resolve(process.cwd(), "src/RealRunRecord.jsx") }] },
  test: {
    environment: "jsdom",
    include: ["../test/*.test.jsx", "src/**/*.test.jsx"],
    setupFiles: ["../test/setup-jest-dom.js"]
  }
});
