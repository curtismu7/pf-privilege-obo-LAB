// GET /api/shelf (shared/shelf-link-server): the Demo Shelf URL for the header's Shelf link, from SHELF_URL; null when unset.
// The vendored ShelfLink.jsx and shelfLink.js match ShelfLink.sha256 byte for byte: change them in AI-DEMO-Standalone shared/, re-vendor, re-pin.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildServer } from "../server/src/index.js";
import { stop, startVerified } from "./test-helpers.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

async function shelf(env) {
  process.env.LAB_ALLOWED_HOSTS = "localhost:7812,127.0.0.1:7812";
  const srv = await startVerified(async () => {
    const s = buildServer({ env }).listen(0, "127.0.0.1");
    await new Promise((r) => s.on("listening", r));
    return s;
  });
  try {
    const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/shelf`);
    return { status: res.status, cache: res.headers.get("cache-control"), body: await res.json() };
  } finally {
    await stop(srv);
  }
}

test("GET /api/shelf answers SHELF_URL (trailing slash trimmed), not cached", async () => {
  const r = await shelf({ SHELF_URL: "https://shelf.example:8443/demo-shelf/" });
  assert.equal(r.status, 200);
  assert.equal(r.cache, "no-store");
  assert.deepEqual(r.body, { shelfUrl: "https://shelf.example:8443/demo-shelf" });
});

test("GET /api/shelf answers null when SHELF_URL is unset (and no settings file has it)", async () => {
  const r = await shelf({ STANDALONE_ENV: "/dev/null", HOME: "/nonexistent" });
  assert.deepEqual(r.body, { shelfUrl: null });
});

test("the vendored ShelfLink.jsx and shelfLink.js match ShelfLink.sha256, which names the shared commit", () => {
  const pinText = readFileSync(join(root, "web/src/components/ShelfLink.sha256"), "utf8");
  assert.match(pinText.split("\n")[0], /^# vendored byte for byte from curtismu7\/AI-DEMO-Standalone shared\/shelf-link and shared\/shelf-link-server at [0-9a-f]{7,40}/);
  const where = { "ShelfLink.jsx": "web/src/components/ShelfLink.jsx", "shelfLink.js": "server/src/shelfLink.js" };
  const pins = pinText.split("\n").filter((l) => /^[0-9a-f]{64}\s/.test(l)).map((l) => l.split(/\s+/));
  assert.deepEqual(pins.map(([, f]) => f).sort(), Object.keys(where).sort());
  for (const [hash, file] of pins) assert.equal(createHash("sha256").update(readFileSync(join(root, where[file]))).digest("hex"), hash, `${file} differs from ShelfLink.sha256 (hand-edited, or re-vendored without re-pinning)`);
});
