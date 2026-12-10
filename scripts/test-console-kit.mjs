#!/usr/bin/env node
// Run the unchanged shared ConsoleViews test in the monorepo shape its final
// byte-identity assertion expects. The lab and shared kit stay byte-identical.
import { spawn, execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const pin = "c158c981435e20eaa5cad645f411a09dac91660e";
const source = process.env.KIT_PIN_SOURCE;
const temp = await mkdtemp(join(tmpdir(), "pfo-console-kit-"));
const lab = join(temp, "lab");
const web = join(lab, "web");
const shared = join(temp, "shared", "agent-run");

async function canonical(relative) {
  if (source) return readFile(join(source, relative));
  const origin = "https://raw.githubusercontent.com/curtismu7";
  const response = await fetch(`${origin}/AI-DEMO-Standalone/${pin}/${relative}`, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Pinned kit download failed (${response.status}): ${relative}`);
  return Buffer.from(await response.arrayBuffer());
}

try {
  if (source) {
    const actual = execFileSync("git", ["-C", source, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    if (actual !== pin) throw new Error(`KIT_PIN_SOURCE is ${actual}, not the pinned ${pin}`);
    await cp(join(source, "shared", "agent-run"), shared, { recursive: true });
  } else {
    const manifest = String(await canonical("shared/agent-run/agent-run.sha256"));
    const files = ["README.md", "agent-run.sha256", ...[...manifest.matchAll(/^[0-9a-f]{64}  (.+)$/gm)].map((match) => match[1])];
    await mkdir(shared, { recursive: true });
    for (const file of files) {
      await mkdir(dirname(join(shared, file)), { recursive: true });
      await writeFile(join(shared, file), await canonical(`shared/agent-run/${file}`));
    }
  }
  await cp(join(root, "web", "src"), join(web, "src"), { recursive: true });
  // Load the setup through the real dependencies, not a copied setup outside
  // the module-resolution root (which loads a second, unextended Vitest).
  await mkdir(join(web, "src", "mocks"), { recursive: true });
  await writeFile(join(web, "src", "mocks", "ConsoleMock.jsx"), await canonical("agent-ui-mocks/web/src/mocks/ConsoleMock.jsx"));
  await symlink(join(root, "node_modules"), join(web, "node_modules"), "dir");
  await writeFile(join(web, "package.json"), '{"type":"module"}\n');
  await writeFile(join(web, "vitest.config.js"), `import { defineConfig } from "vitest/config";
import { resolve } from "node:path";
export default defineConfig({
  server: { fs: { strict: false } },
  resolve: { alias: [{ find: "../evidence/RunRecord", replacement: resolve(process.cwd(), "src/RealRunRecord.jsx") }] },
  test: { environment: "jsdom", include: ["src/agent-run/ConsoleViews.test.jsx"], setupFiles: [${JSON.stringify(join(root, "test", "setup-jest-dom.js"))}] }
});
`);
  const child = spawn(process.execPath, [join(root, "node_modules", "vitest", "vitest.mjs"), "run", "src/agent-run/ConsoleViews.test.jsx", "--maxWorkers=2"], { cwd: web, stdio: "inherit" });
  const code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (status, signal) => signal ? reject(new Error(`Shared Console test ended on ${signal}`)) : resolve(status ?? 1));
  });
  if (code) process.exitCode = code;
} finally {
  await rm(temp, { recursive: true, force: true });
}
