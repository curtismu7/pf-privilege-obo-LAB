import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    include: ["../test/*.test.jsx", "src/**/*.test.jsx"],
    setupFiles: ["../test/setup-jest-dom.js"]
  }
});
