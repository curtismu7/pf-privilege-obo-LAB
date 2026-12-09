import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import React from "react";
import App from "../web/src/App.jsx";
import { consoleGraph } from "../web/src/consoleDiagram.js";
import { buildRealEvidence } from "../server/src/evidenceHops.js";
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

  it("spreads the actual OBO actors across the Console canvas without changing evidence", () => {
    const hops = [hop, { ...hop, n: 2, from: "bff", to: "privilege" }, { ...hop, n: 3, from: "bff", to: "privilege" }, { ...hop, n: 4, from: "privilege", to: "mcp" }];
    const graph = consoleGraph(hops);
    expect(graph.nodes.map(({ id, x, y }) => ({ id, x, y }))).toEqual([
      { id: "bff", x: 0, y: 0 }, { id: "idp", x: 465, y: 0 },
      { id: "privilege", x: 465, y: 185 }, { id: "mcp", x: 930, y: 185 },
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
    const phone = consoleGraph(hops, 305);
    expect(phone.nodes.every((node) => node.x === undefined && node.y === undefined)).toBe(true);
    expect(phone.edges).toEqual(graph.edges);
  });

  it("confines the lab Console adapter to imports and the topology layout key", () => {
    const pinned = readFileSync(resolve(process.cwd(), "../web/src/agent-run/ConsoleViews.jsx"), "utf8");
    const actual = readFileSync(resolve(process.cwd(), "../web/src/AgentConsoleViews.jsx"), "utf8");
    expect(actual).toContain('runKey={`${run?.runKey}-${topologyLayoutKey || "default"}`}');
    const restored = actual
      .replace(/\/\/ Lab integration[\s\S]*?import "\.\/agent-run\/console\.css";/, 'import "./console.css";')
      .replace(/"\/src\//g, '"../').replace(/"\.\/agent-run\//g, '"./')
      .replaceAll(", topologyLayoutKey", "")
      .replace('runKey={`${run?.runKey}-${topologyLayoutKey || "default"}`}', "runKey={run?.runKey}")
      .replace(" intro={intro} topologyLayoutKey={topologyLayoutKey}", " intro={intro}");
    expect(restored).toBe(pinned);
  });

  it("keeps distinct issued subject and actor tokens raw/decoded across Console and Details", async () => {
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
    run.evidenceHops = buildRealEvidence(run);
    global.fetch = (path) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(path === "/api/catalog" ? { scenarios } : path === "/api/info" ? { source: "real", realAvailable: true } : path === "/api/real/obo/run" ? run : path.startsWith("/api/run-observability") ? { source: "real", rows: [] } : {}) });
    render(<App />);
    fireEvent.change(await screen.findByRole("combobox", { name: "All prompts" }), { target: { value: "real-actor" } });
    await screen.findByTestId("console-token-1");
    expect(screen.getAllByTestId(/^console-token-\d+$/)).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "Expand subject token (the user's)" }));
    expect(within(screen.getByTestId("console-token-1")).getByRole("button", { name: "Encoded", exact: true })).toBeTruthy();
    expect(within(screen.getByTestId("console-token-1")).getByTestId("console-token-header")).toHaveTextContent("none");
    expect(within(screen.getByTestId("console-token-1")).getByTestId("console-token-claims")).toHaveTextContent("subject-user");
    fireEvent.click(screen.getByRole("button", { name: "Expand actor token (the agent's)" }));
    fireEvent.click(within(screen.getByTestId("console-token-3")).getByRole("button", { name: "Decoded", exact: true }));
    expect(within(screen.getByTestId("console-token-3")).getByTestId("console-token-claims")).toHaveTextContent("agent-client");
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    fireEvent.click(await screen.findByTestId("evtab-tokens"));
    expect(screen.getAllByTestId(/^token-card-/)).toHaveLength(4);
    fireEvent.click(screen.getByTestId("token-card-3"));
    expect(screen.getByTestId("tokens-detail")).toHaveTextContent("Actor token (the agent's)");
    expect(screen.getByTestId("tokens-claims")).toHaveTextContent("agent-client");
    expect(screen.getByText("New token (backend claims only)")).toBeTruthy();
    expect(document.body.textContent).not.toContain("not-public");
  });

  it("shows an issued opaque subject as raw unreadable evidence, never invented claims", () => {
    const opaque = "opaque-issued-subject-not-a-jwt";
    const run = { shape: "agent", frames: [{ n: 1, id: "signin", state: "ok", token: { kind: "ID token", raw: opaque } }] };
    const hops = buildRealEvidence(run);
    expect(hops[0].response.body).toEqual({ subject_token: opaque });
    expect(hops[0].response.body.decoded).toBeUndefined();
  });
});
