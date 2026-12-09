import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, within } from "@testing-library/react";
import React from "react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import App from "../web/src/App.jsx";

// The header's Shelf link back to the Demo Shelf (owner, 2026-12-03): <ShelfLink/> in the TopMenu asks this lab's GET /api/shelf, which answers from SHELF_URL.
beforeAll(() => {
  global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  global.DOMMatrixReadOnly = class { constructor() {} };
  if (!HTMLElement.prototype.hasPointerCapture) HTMLElement.prototype.hasPointerCapture = () => false;
  if (!HTMLElement.prototype.releasePointerCapture) HTMLElement.prototype.releasePointerCapture = () => {};
});
afterEach(() => cleanup());
const activeShell = () => within(document.querySelector(".agent-lab-root > div:not([hidden])"));

function stubFetch(shelf) {
  const calls = [];
  const res = (body, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
  global.fetch = (path) => {
    calls.push(path);
    if (path === "/api/shelf") return res(shelf);
    if (path === "/api/catalog") return res({ steps: [], scenarios: [], issues: [], does: [], cant: [] });
    if (path === "/api/info") return res({ source: "mock", realAvailable: false, realReason: "no real" });
    return res({}, 404);
  };
  return calls;
}

describe("Shelf link in the header", () => {
  it("shows once in the top menu and opens the Demo Shelf from /api/shelf in a new tab", async () => {
    stubFetch({ shelfUrl: "https://shelf.example:8443/demo-shelf" });
    render(<App />);
    await screen.findByTestId("console-view");
    const bar = within(activeShell().getByTestId("top-menu"));
    const link = await bar.findByRole("link", { name: "Shelf" });
    expect(link).toHaveAttribute("href", "https://shelf.example:8443/demo-shelf");
    expect(link).toHaveAttribute("target", "_blank");
    expect(activeShell().getAllByRole("link", { name: "Shelf" })).toHaveLength(1);
  });

  it("without a shelf URL there is no link, never a broken one", async () => {
    const calls = stubFetch({ shelfUrl: null });
    render(<App />);
    await screen.findByTestId("console-view");
    await waitFor(() => expect(calls).toContain("/api/shelf"));
    await new Promise((r) => setTimeout(r, 30));
    expect(activeShell().queryByRole("link", { name: "Shelf" })).toBeNull();
  });
});

describe("compose passes SHELF_URL to the container", () => {
  it("sets SHELF_URL in the service environment, defaulting to the lab-proxy shelf (a container cannot read ~/Development/.env)", () => {
    const compose = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "docker-compose.yml"), "utf8");
    expect(compose).toMatch(/^\s+- SHELF_URL=\$\{SHELF_URL:-https:\/\/local\.ping-devops\.com:8443\/demo-shelf\}$/m);
  });
});
