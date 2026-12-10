import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within, act } from "@testing-library/react";
import React from "react";
import App from "../web/src/App.jsx";
import { consoleDefaultGraph, consoleGraph } from "../web/src/consoleDiagram.js";
import { buildMockEvidence, buildRealEvidence } from "../server/src/evidenceHops.js";
import { readFileSync } from "node:fs";
// Relative repository paths also work in the kit runner's temporary checkout.
import { resolve } from "node:path";
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, readFileSync: (path, encoding) => String(path).endsWith("hop-catalog.json") ? "[]" : actual.readFileSync(path, encoding) };
});

const hop = { schema: "demo-hop/1", n: 1, kind: "sign-in", from: "bff", to: "idp", verdict: "ok", label: "Mock sign-in", mock: true, source: "mock", request: { method: "POST", url: "/api/mint-subject" }, response: { status: 200 } };
const scenarios = [{ id: "happy-read", label: "OBO happy path (read tier)", tool: "ListIndexTool", scope: "mcp", expect: "allow" }, { id: "actor-garbage-actor", label: "Two tokens (actor): garbage actor", group: "Two tokens (actor)", tool: "whoami", scope: "mcp", expect: "refuse-actor" }];
function api() {
  const calls = [];
  global.fetch = (path, opts = {}) => {
    calls.push({ path, opts });
    const body = path === "/api/catalog" ? { scenarios } : path === "/api/info" ? { source: "mock", realAvailable: false, gatewayCheckAvailable: false } : path === "/api/run" ? { id: "r1", scenario: "happy-read", ok: true, http: 200, evidenceHops: [hop] } : path === "/api/reset" ? { ok: true } : path.startsWith("/api/run-observability") ? { source: "mock", rows: [] } : {};
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
  };
  return calls;
}

beforeEach(() => { localStorage.clear(); localStorage.setItem("pfo.mode", "mock"); sessionStorage.clear(); });
afterEach(() => cleanup());

describe("the pinned Console first standard", () => {
  it("starts on the shared Console, not a lab-owned shell or Agent + Evidence only", async () => {
    api();
    render(<App />);
    expect(await screen.findByTestId("console-view")).toBeTruthy();
    expect(screen.getByLabelText("Request flow")).toBeTruthy();
    expect(screen.getByLabelText("Preset prompts")).toBeTruthy();
    expect(screen.queryByLabelText("Lab page")).toBeNull();
    expect(screen.getByRole("combobox", { name: "All prompts" })).toBeTruthy();
  });

  it("keeps the empty chat compact and visible, then returns run panels to normal dimensions", async () => {
    const calls = api();
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("console-view")).toHaveAttribute("data-run", "empty"));
    const layout = readFileSync(resolve(import.meta.dirname, "../web/src/ConsoleLayout.css"), "utf8");
    expect(layout).toContain('[data-run="empty"]');
    expect(layout).toMatch(/--console-row-height:\s*clamp\(170px, 24dvh, 240px\)/);
    expect(screen.getByTestId("tokens-empty")).toBeTruthy();
    expect(screen.getByTestId("composer-input")).toBeVisible();
    expect(screen.getByRole("button", { name: "Send", exact: true })).toBeVisible();
    fireEvent.click(screen.getByTestId("console-prompt-mock-happy-read"));
    await waitFor(() => expect(screen.getByTestId("console-view")).toHaveAttribute("data-run", "active"));
    fireEvent.click(screen.getAllByTestId("reset").at(-1));
    await waitFor(() => expect(screen.getByTestId("console-view")).toHaveAttribute("data-run", "empty"));
    expect(calls.some((call) => call.path === "/api/reset")).toBe(true);
    expect(screen.getByTestId("composer-input")).toBeVisible();
  });

  it("compacts the empty Console when it mounts after starting in Details", async () => {
    sessionStorage.setItem("agentRun.console:pf-privilege-obo", JSON.stringify("details"));
    api();
    render(<App />);
    await screen.findByTestId("evidence-column");
    expect(screen.queryByTestId("console-view")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Console view" }));
    await waitFor(() => expect(screen.getByTestId("console-view")).toHaveAttribute("data-run", "empty"));
    expect(screen.getByTestId("composer-input")).toBeVisible();
    expect(screen.getByRole("button", { name: "Send", exact: true })).toBeVisible();
  });

  it("preserves one run, conversation, selected hop and reveal across Console and Details without a replay", async () => {
    const calls = api();
    render(<App />);
    await screen.findByTestId("console-view");
    fireEvent.click(screen.getByTestId("console-prompt-mock-happy-read"));
    await screen.findByText(/OBO happy path \(read tier\).*finished/);
    expect(screen.getByTestId("composer-input").value).toBe("");
    expect(calls.filter((c) => c.path === "/api/run")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(await screen.findByTestId("evidence-column")).toBeTruthy();
    fireEvent.click(screen.getByTestId("row-1"));
    expect(screen.getByTestId("step-detail").textContent).toContain("Mock sign-in");
    expect(screen.getByText(/OBO happy path \(read tier\).*finished/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Console view" }));
    expect(await screen.findByTestId("console-view")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(await screen.findByTestId("step-detail")).toHaveTextContent("Mock sign-in");
    expect(screen.getByTestId("evidence-count").textContent).toBe("1 of 1 hops");
    expect(calls.filter((c) => c.path === "/api/run")).toHaveLength(1);
  });

  it("measures a fresh run canvas when returning from Details", async () => {
    const previousObserver = global.ResizeObserver;
    const observed = [];
    global.ResizeObserver = class {
      constructor(callback) { this.callback = callback; this.target = null; this.connected = true; observed.push(this); }
      observe(target) { if (!target) throw new TypeError("ResizeObserver requires a canvas element"); this.target = target; }
      disconnect() { this.connected = false; /* Retain detached nodes for mount assertions. */ }
      unobserve() {}
    };
    try {
      api();
      render(<App />);
      await screen.findByTestId("console-view");
      fireEvent.click(screen.getByTestId("console-prompt-mock-happy-read"));
      await screen.findByText(/OBO happy path \(read tier\).*finished/);
      const first = screen.getByTestId("console-diagram-canvas");
      await waitFor(() => expect(observed.some((entry) => entry.target === first && entry.callback.toString().includes("setConsoleWidth"))).toBe(true));
      await waitFor(() => expect(observed.some((entry) => entry.target === first && entry.connected)).toBe(true));
      fireEvent.click(screen.getByRole("button", { name: "Show details" }));
      await screen.findByTestId("evidence-column");
      fireEvent.click(screen.getByRole("button", { name: "Console view" }));
      const returned = await screen.findByTestId("console-diagram-canvas");
      expect(returned).not.toBe(first);
      await waitFor(() => expect(observed.some((entry) => entry.target === returned && entry.connected && entry.callback.toString().includes("setConsoleWidth"))).toBe(true));
      await waitFor(() => expect(observed.filter((entry) => entry.target?.isConnected && entry.connected && entry.callback.toString().includes("setConsoleWidth")).length).toBe(1));
      const measure = observed.findLast((entry) => entry.target === returned && entry.connected && entry.callback.toString().includes("setConsoleWidth"));
      await act(async () => { measure.callback([{ contentRect: { width: 1514 } }]); });
      await waitFor(() => expect(document.querySelector('[data-testid="tp-node-idp"]')?.parentElement.style.transform).toMatch(/^translate\(622px,\s?0px\)$/));
      fireEvent.click(screen.getByTestId("console-prompt-mock-happy-read"));
      await waitFor(() => expect(screen.getAllByText(/OBO happy path \(read tier\).*finished/).length).toBe(2));
      expect(screen.getByTestId("tp-node-idp").parentElement.style.transform).toMatch(/^translate\(622px,\s?0px\)$/);
      await act(async () => { measure.callback([{ contentRect: { width: 1014 } }]); });
      await waitFor(() => expect(screen.getByTestId("tp-node-idp").parentElement.style.transform).toMatch(/^translate\(372px,\s?0px\)$/));
    } finally { global.ResizeObserver = previousObserver; }
  });

  it("replaces the diagram and evidence when a second different prompt runs", async () => {
    const deny = { ...hop, n: 1, kind: "gateway-check", from: "gateway", to: "privilege", verdict: "deny", label: "Scope denied" };
    const requests = [];
    global.fetch = (path, opts = {}) => {
      requests.push({ path, opts });
      const scenario = path === "/api/run" ? JSON.parse(opts.body).scenario : null;
      const body = path === "/api/catalog" ? { scenarios: [...scenarios, { id: "cedar-block", label: "Cedar blocks by scope", tool: "SearchIndexTool", scope: "mcp", expect: "deny" }] }
        : path === "/api/info" ? { source: "mock", realAvailable: false, gatewayCheckAvailable: false }
          : path === "/api/run" ? { id: scenario, scenario, ok: scenario === "happy-read", http: scenario === "happy-read" ? 200 : 403, evidenceHops: [scenario === "happy-read" ? hop : deny] } : path.startsWith("/api/run-observability") ? { source: "mock", rows: [] } : path === "/api/reset" ? { ok: true } : {};
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
    };
    render(<App />);
    fireEvent.click(await screen.findByTestId("console-prompt-mock-happy-read"));
    await screen.findByText(/OBO happy path \(read tier\).*finished/);
    expect(screen.getByTestId("console-progress-status")).toHaveTextContent("Run complete");
    fireEvent.click(screen.getByTestId("console-prompt-mock-cedar-block"));
    await waitFor(() => expect(requests.filter((r) => r.path === "/api/run")).toHaveLength(2));
    expect(requests.filter((r) => r.path === "/api/run").map((r) => JSON.parse(r.opts.body))).toEqual([{ scenario: "happy-read" }, { scenario: "cedar-block" }]);
    await screen.findByText(/Cedar blocks by scope.*finished/);
    expect(await screen.findByTestId("console-refusal")).toHaveTextContent("Scope denied");
    expect(screen.getByTestId("console-progress-status")).toHaveTextContent("Run stopped at step 1 of 1 · Refused");
    expect(screen.queryByText("Mock PingFederate signs in the person and issues the subject token.")).toBeNull();
    expect(screen.getByTestId("now-line")).toHaveTextContent("Stopped at step 1: Scope denied");
  });

  it("keeps the shared shell mounted while opening Teaching, Raw Real frames, Story and Console", async () => {
    api();
    render(<App />);
    await screen.findByTestId("console-view");
    const shell = () => within(document.querySelector(".agent-lab-pages"));
    fireEvent.click(screen.getByRole("link", { name: "Teaching + logs", exact: true }));
    expect(document.getElementById("teaching-main").hidden).toBeFalsy();
    expect(shell().getByTestId("nav-agent")).toBeTruthy();
    fireEvent.click(shell().getByTestId("nav-real"));
    expect(document.getElementById("teaching-main").hidden).toBeFalsy();
    expect(shell().getByTestId("nav-agent")).toBeTruthy();
    fireEvent.click(shell().getByTestId("nav-agent"));
    fireEvent.click(screen.getByTestId("extra-view-switch"));
    expect(screen.getByTestId("real-obo")).toBeTruthy();
    fireEvent.click(shell().getByTestId("story-toggle-story"));
    expect(await screen.findByTestId("story-exit")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-exit"));
    expect(shell().getByTestId("nav-agent")).toBeTruthy();
    expect(await screen.findByTestId("console-view")).toBeTruthy();
    fireEvent.click(screen.getByTestId("extra-view-switch"));
    expect(screen.getByTestId("evidence-column")).toBeTruthy();
    fireEvent.click(document.querySelector(".agent-lab-root > div:not([hidden]) [data-testid='nav-agent']"));
    expect(await screen.findByTestId("console-view")).toBeTruthy();
  });

  it("Story really opens the Console landing from its initial Details view", { timeout: 15000 }, async () => {
    sessionStorage.setItem("agentRun.console:pf-privilege-obo", JSON.stringify("details"));
    api();
    global.fetch = (path) => Promise.resolve({ ok: true, status: 200, json: async () => {
      if (path === "/api/story") {
        const slide = { title: "A slide", lead: "Short enough.", verdict: "", header: null, colA: { heading: "A", lines: ["One"] }, colB: { heading: "B", lines: ["Two"] }, image: null, wide: false, style: null };
        return {
          opening: slide, closing: slide,
          slides: Object.fromEntries(["rfc8693", "contrast1", "console_obo", "contrast2"].map((key) => [key, slide])),
          steps: { sample_walk_intro: { title: "Choose", text: "Pick a flow." }, sample_closing_lead: { text: "Simulated." } },
        };
      }
      return path === "/api/catalog" ? { scenarios } : path === "/api/info" ? { source: "mock", realAvailable: false, gatewayCheckAvailable: false } : path.startsWith("/api/run-observability") ? { source: "mock", rows: [] } : {};
    } });
    localStorage.setItem("pfo.story.view", "story");
    render(<App />);
    await screen.findByTestId("story-bar");
    for (const key of ["opening", "rfc8693", "contrast1", "console_obo", "contrast2"]) {
      await waitFor(() => expect(screen.getByTestId("story-bar")).toHaveAttribute("data-step-key", key));
      expect(screen.queryByTestId("story-warn")).toBeNull();
      fireEvent.click(screen.getByTestId("story-next"));
    }
    await waitFor(() => expect(screen.getByTestId("story-bar")).toHaveAttribute("data-step-key", "sample_walk_intro"));
    expect(await screen.findByTestId("console-view")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "All prompts" })).toBeTruthy();
    await waitFor(() => expect(document.getElementById("teaching-main")).toHaveAttribute("hidden"));
    fireEvent.click(screen.getByTestId("story-exit"));
    await screen.findByTestId("story-toggle-story");
    fireEvent.click(screen.getByTestId("extra-view-switch"));
    fireEvent.click(document.querySelector(".agent-lab-root > div:not([hidden]) [data-testid='story-toggle-story']"));
    await screen.findByTestId("story-bar");
    for (const key of ["opening", "rfc8693", "contrast1", "console_obo", "contrast2"]) {
      await waitFor(() => expect(screen.getByTestId("story-bar")).toHaveAttribute("data-step-key", key));
      fireEvent.click(screen.getByTestId("story-next"));
    }
    await waitFor(() => expect(screen.getByTestId("story-bar")).toHaveAttribute("data-step-key", "sample_walk_intro"));
    expect(await screen.findByTestId("console-view")).toBeTruthy();
  });

  it("draws neutral protocol actors before a run, without inventing evidence", async () => {
    const calls = api();
    render(<App />);
    await screen.findByTestId("console-view");
    const canvas = await screen.findByTestId("topology-canvas");
    expect(within(canvas).getByTestId("tp-node-bff")).toBeTruthy();
    expect(within(canvas).getByTestId("tp-node-mcp")).toBeTruthy();
    expect(consoleDefaultGraph(false).edges.every((edge) => edge.pending && edge.source && edge.target)).toBe(true);
    expect(consoleDefaultGraph(false).edges.every((edge) => !/^h\d+$/.test(edge.id))).toBe(true);
    expect(canvas.querySelectorAll('[data-testid^="tp-node-"][data-state="deny"]')).toHaveLength(0);
    expect(screen.queryByTestId("console-progress-status")).toBeNull();
    expect(screen.getByTestId("tokens-empty")).toBeTruthy();
    expect(calls.some((call) => call.path === "/api/run")).toBe(false);
    expect(consoleDefaultGraph(false).nodes.every((node) => node.x != null && node.y != null)).toBe(true);
    expect(consoleDefaultGraph(true).nodes.map((node) => node.id)).toEqual(["bff", "idp", "privilege", "mcp"]);
  });

  it("spreads the actual OBO actors across the Console canvas without changing evidence", () => {
    const hops = [hop, { ...hop, n: 2, from: "bff", to: "privilege" }, { ...hop, n: 3, from: "bff", to: "privilege" }, { ...hop, n: 4, from: "privilege", to: "mcp" }];
    const graph = consoleGraph(hops);
    // The pinned diagram remounts for incoming dimensions before its supplied
    // graph settles: its default 240px canvas must contain 190 x 56 actors.
    expect(Math.max(...graph.nodes.filter((node) => node.y != null).map((node) => node.y)) + 56).toBeLessThanOrEqual(240);
    expect(graph.nodes.map(({ id, x, y }) => ({ id, x, y }))).toEqual([
      { id: "bff", x: 0, y: 0 }, { id: "idp", x: 465, y: 0 },
      { id: "privilege", x: 465, y: 120 }, { id: "mcp", x: 930, y: 120 },
    ]);
    const wide = consoleGraph([hop], 1510);
    expect(wide.nodes.map(({ id, x, y }) => [id, x, y])).toEqual([["bff", 0, 0], ["idp", 620, 0]]);
    const doorway = consoleGraph([{ ...hop, from: "custom", to: "door" }], 1510);
    expect(new Set(doorway.nodes.map(({ x, y }) => `${x}:${y}`)).size).toBe(2);
    const mixed = consoleGraph([{ ...hop, from: "bff", to: "custom" }, { ...hop, n: 2, from: "custom", to: "idp" }]);
    expect(new Set(mixed.nodes.map(({ x, y }) => `${x}:${y}`)).size).toBe(mixed.nodes.length);
    expect(graph.edges.map((edge) => [edge.source, edge.target, edge.hop.n])).toEqual([
      ["bff", "idp", 1], ["bff", "privilege", 2], ["bff", "privilege", 3], ["privilege", "mcp", 4],
    ]);
    const identity = consoleGraph([hop, { ...hop, n: 2 }], 1510);
    expect(identity.edges.every((edge) => !consoleDefaultGraph(false).edges.some((neutral) => neutral.id === edge.id))).toBe(true);
    expect(identity.edges.map((edge) => [edge.sourceHandle, edge.targetHandle, edge.sag])).toEqual([["s-b", "t-b", 28], ["s-b", "t-b", 28]]);
    const phone = consoleGraph(hops, 305);
    expect(phone.nodes.every((node) => node.x === undefined && node.y === undefined)).toBe(true);
    const routeEvidence = ({ source, target, hop }) => ({ source, target, hop });
    expect(phone.edges.map(routeEvidence)).toEqual(graph.edges.map(routeEvidence));
    expect(phone.edges.every((edge) => edge.sourceHandle === undefined && edge.targetHandle === undefined && edge.sag === undefined)).toBe(true);
  });

  it("keeps ordinary Mock's two gateways apart across the full canvas", () => {
    const hops = buildMockEvidence({ scenario: "happy", subjectToken: { claims: { sub: "person" } }, token: { claims: { act: { sub: "agent" } } }, hops: ["nhi", "grant", "cedar", "backend"].map((stage) => ({ stage, ok: true })), trace: {}, http: 200 });
    const graph = consoleGraph(hops, 1510);
    expect(hops.filter((hop) => hop.to === "gateway").length).toBeGreaterThan(0);
    expect(new Set(graph.nodes.map(({ x, y }) => `${x}:${y}`)).size).toBe(graph.nodes.length);
    expect(Object.fromEntries(graph.nodes.map(({ id, x, y }) => [id, [x, y]]))).toMatchObject({
      gateway: [620, 120], privilege: [1240, 0], mcp: [1240, 120],
    });
  });

  it("retains empty/Reset sizing around the canonical Console", () => {
    const surface = readFileSync(resolve(import.meta.dirname, "../web/src/RealTokenSurface.jsx"), "utf8");
    expect(surface).toMatch(/import ConsoleViews from "\.\/agent-run\/ConsoleViews\.jsx"/);
    expect(surface).not.toMatch(/AgentConsoleViews/);
  });

  it("renders the canonical layout and wires Start over through the lab wrapper's layoutProps", () => {
    const app = readFileSync(resolve(import.meta.dirname, "../web/src/AgentEvidence.jsx"), "utf8");
    const surface = readFileSync(resolve(import.meta.dirname, "../web/src/RealTokenSurface.jsx"), "utf8");
    expect(app).toMatch(/onStartOver=\{onStartOver\}/);
    expect(surface).toMatch(/<ConsoleViews \{\.\.\.props\} layoutProps=\{\{ onStartOver: props\.onStartOver, evidence: props\.evidence, agent: props\.agent \}\}/);
  });

  it("hides issued subject and actor tokens and shows the same server comparison in Console and Details", async () => {
    const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const jwt = (payload) => `${b64({ alg: "none", typ: "JWT" })}.${b64(payload)}.`;
    const subjectId = jwt({ iss: "https://pf.example", sub: "subject-user", aud: "signin-client" });
    const subjectAccess = jwt({ iss: "https://pf.example", sub: "subject-user", act: { sub: "agent-client" }, aud: "gateway" });
    const actor = jwt({ iss: "https://pf.example", sub: "agent-client", aud: "gateway" });
    const token = (kind, raw) => ({ kind, raw, header: { alg: "none", typ: "JWT" }, claims: JSON.parse(Buffer.from(raw.split(".")[1], "base64url").toString()) });
    const run = { id: "real-two", shape: "actor", ok: true, frames: [
      { n: 1, id: "signin", state: "ok", summary: "Subject issued", token: token("ID token", subjectId) },
      { n: 2, id: "exchange", state: "ok", summary: "Subject exchanged", token: token("access token", subjectAccess), request: { params: [{ name: "subject_token", value: subjectId }, { name: "password", value: "not-public" }] } },
      { n: 3, id: "actor-grant", state: "ok", summary: "Actor issued", token: token("actor access token", actor) },
      { n: 4, id: "whoami", state: "ok", summary: "Backend answered", request: { params: [{ name: "Authorization", value: `Bearer ${subjectAccess}` }, { name: "X-Actor-Token", value: `Bearer ${actor}` }] }, backend: { subject: "gateway-person", actor: { sub: "gateway-agent" }, audience: "backend", issuer: "https://pf.example", scope: "mcp" } },
    ] };
    run.tokenClaimComparison = {
      title: "What changed", omitted: ["exp", "iat", "jti"], rows: [
        { name: "sub", incoming: { subject: "subject-user", actor: "agent-client" }, outgoing: "gateway-person", status: "Changed" },
        { name: "aud", incoming: { subject: "gateway", actor: "gateway" }, outgoing: "backend", status: "Changed" },
        { name: "act", incoming: { subject: "not present in the token the lab sent", actor: "not present in the token the lab sent" }, outgoing: { sub: "gateway-agent" }, status: "Added" },
      ],
    };
    run.evidenceHops = buildRealEvidence(run);
    global.fetch = (path) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(path === "/api/catalog" ? { scenarios } : path === "/api/info" ? { source: "real", realAvailable: true } : path === "/api/real/obo/run" ? run : path.startsWith("/api/run-observability") ? { source: "real", rows: [] } : {}) });
    render(<App />);
    fireEvent.change(await screen.findByRole("combobox", { name: "All prompts" }), { target: { value: "real-actor" } });
    await screen.findByTestId("console-view");
    screen.getByRole("region", { name: "Active Tokens" });
    await screen.findByTestId("token-card-1");
    expect(screen.queryAllByTestId(/^token-card-\d+$/)).toHaveLength(1);
    expect(screen.getByTestId("tokens-view")).toHaveTextContent("New token (backend claims only)");
    expect(screen.getByTestId("what-changed")).toHaveTextContent("subject-user");
    expect(screen.getByTestId("what-changed")).toHaveTextContent("Added");
    // Actor is narrow and empty in the two-token gateway flow; the Actor column
    // persists instead of hiding Status off-screen. Responsive styles wrap/stack
    // every cell, rather than adding a clipped five-column minimum width.
    const styles = readFileSync(resolve(import.meta.dirname, "../web/src/RealTokensView.css"), "utf8");
    expect(styles).toMatch(/table-layout:\s*fixed/);
    expect(styles).not.toMatch(/overflow-x:\s*auto|min-width:\s*34rem/);
    expect(styles).toMatch(/@container \(max-width: 31rem\)/);
    for (const [label, value] of [["Subject token", "subject-user"], ["Actor token", "agent-client"], ["New token", "gateway-person"], ["Status", "Changed"]]) {
      expect(screen.getByTestId("what-changed").querySelector(`[data-label="${label}"]`)).toHaveTextContent(value);
    }
    expect(document.querySelector(".console-tokens .console-grid")).toBeNull();
    expect(screen.queryByRole("button", { name: "Expand subject token (the user's)" })).toBeNull();
    const tokenRegion = document.querySelector(".console-tokens");
    fireEvent.click(screen.getByRole("button", { name: "Collapse Active Tokens" }));
    await waitFor(() => expect(within(tokenRegion).getByTestId("token-card-1").closest("[data-real-token-panel]").hidden).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: "Expand Active Tokens" }));
    await waitFor(() => expect(within(tokenRegion).getByTestId("token-card-1").closest("[data-real-token-panel]").hidden).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    fireEvent.click(await screen.findByTestId("evtab-tokens"));
    expect(screen.getAllByTestId(/^token-card-/)).toHaveLength(1);
    expect(screen.getByTestId("tokens-claims")).toHaveTextContent("gateway-agent");
    expect(screen.getByRole("heading", { name: "New token (backend claims only)" })).toBeTruthy();
    expect(screen.getByTestId("what-changed")).toHaveTextContent("subject-user");
    expect(document.body.textContent).not.toContain("not-public");
    for (const original of [subjectId, subjectAccess, actor]) expect(document.body.textContent).not.toContain(original);
  });

  it("never exposes an issued opaque subject or invents claims", () => {
    const opaque = "opaque-issued-subject-not-a-jwt";
    const run = { shape: "agent", frames: [{ n: 1, id: "signin", state: "ok", token: { kind: "ID token", raw: opaque } }] };
    const hops = buildRealEvidence(run);
    expect(hops[0].response.body).toEqual({ issuance: "Original token value and decode are not shown." });
    expect(JSON.stringify(hops)).not.toContain(opaque);
    expect(hops[0].response.body.decoded).toBeUndefined();
  });
});
