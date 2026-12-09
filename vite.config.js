import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

export default defineConfig({
  resolve: { alias: [{ find: "../evidence/RunRecord", replacement: resolve(process.cwd(), "web/src/RealRunRecord.jsx") }] },
  root: "web",
  plugins: [react()],
  build: { outDir: "../dist", emptyOutDir: true },
  server: {
    port: 7810,
    proxy: { "/api": "http://127.0.0.1:7810" }
  }
});
