import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";
import React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import AgentEvidence from "../web/src/AgentEvidence.jsx";
import App from "../web/src/App.jsx";

const scenarios = [
  { id: "happy-read", label: "OBO happy path (read tier)", tool: "ListIndexTool", scope: "mcp", expect: "allow" },
  { id: "actor-garbage-actor", label: "Two tokens (actor): garbage actor", group: "Two tokens (actor)", tool: "whoami", scope: "mcp", expect: "refuse-actor" },
];
const mockHop = { schema: "demo-hop/1", n: 1, kind: "prompt", from: "browser", to: "agent", title: "Prompt", narrative: "The deterministic prompt selected the flow.", fact: "message only", mock: true, source: "mock", verdict: "ok", spec: { none: true, why: "Only a prompt.", failure: "No bearer token." }, request: {}, response: {} };
const realHop = { ...mockHop, kind: "sign-in", title: "Sign-in", mock: false, source: "real", from: "bff", to: "idp" };

function api(run = { id: "r1", scenario: "happy-read", ok: true, http: 200, hops: [mockHop], evidenceHops: [mockHop] }) {
  const calls = [];
  global.fetch = (path, opts = {}) => {
    calls.push({ path, opts });
    const body = path === "/api/catalog" ? { scenarios } : path === "/api/info" ? { source: "mock", realAvailable: false, gatewayCheckAvailable: false } : path === "/api/run" ? run : path === "/api/real/obo/run" ? { id: "real-1", shape: "agent", evidenceHops: [realHop], frames: [] } : path === "/api/real/obo" ? { configured: false, shapes: {} } : path === "/api/reset" ? { ok: true } : {};
    const status = path === "/api/run" || path === "/api/real/obo/run" ? 200 : path === "/api/reset" ? 200 : 200;
    return Promise.resolve({ ok: true, status, json: () => Promise.resolve(body) });
  };
  return calls;
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => cleanup());

it("loads the shared agent-run layout stylesheet instead of relying on test transforms", async () => {
  const source = readFileSync(resolve(__dirname, "../web/src/AgentEvidence.jsx"), "utf8");
  expect(source).toContain('import "./agent-run/agent-run.css";');
});

describe("Agent + Evidence deterministic landing", () => {
  it("offers every Mock scenario in the one All prompts picker and five Evidence views with Sequence first", async () => {
    api();
    render(<AgentEvidence catalog={{ scenarios }} source="mock" onRan={() => {}} />);
    expect(screen.getByTestId("evidence-column")).toBeTruthy();
    expect(screen.getByTestId("evidence-tabs").textContent).toBe("SequenceMovie reelTopologyTokensFlow");
    expect(screen.getByTestId("evtab-sequence").getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByTestId("toggle-run-record")).toBeNull();
    const picker = screen.getByRole("combobox", { name: "All prompts" });
    expect(picker.textContent).toContain("All prompts");
    expect(picker.textContent).toContain("OBO happy path (read tier)");
    expect(picker.textContent).toContain("Two tokens (actor): garbage actor");
  });

  it("unknown text produces a clarification and no request", async () => {
    const calls = api();
    render(<AgentEvidence catalog={{ scenarios }} source="mock" onRan={() => {}} />);
    fireEvent.change(screen.getByTestId("composer-input"), { target: { value: "invent something else" } });
    fireEvent.click(screen.getByTestId("composer-send"));
    await screen.findByText(/Pick a scenario from All prompts/);
    expect(calls.filter((c) => c.path === "/api/run" || c.path === "/api/real/obo/run")).toHaveLength(0);
  });

  it("selecting a scenario runs exactly that scenario, shows its reply and reveals Run record off by default", async () => {
    const calls = api();
    const onRan = vi.fn();
    render(<AgentEvidence catalog={{ scenarios }} source="mock" onRan={onRan} />);
    fireEvent.change(screen.getByRole("combobox", { name: "All prompts" }), { target: { value: "mock-happy-read" } });
    await waitFor(() => expect(calls.some((c) => c.path === "/api/run")).toBe(true));
    expect(JSON.parse(calls.find((c) => c.path === "/api/run").opts.body).scenario).toBe("happy-read");
    await screen.findByText(/OBO happy path \(read tier\).*finished/i);
    await waitFor(() => expect(screen.getByTestId("evidence-count").textContent).toBe("1 of 1 hops"));
    expect(screen.getByTestId("row-1")).toBeTruthy();
    const record = screen.getByTestId("toggle-run-record");
    expect(record.getAttribute("aria-pressed")).toBe("false");
    expect(onRan).toHaveBeenCalledWith("r1");
  });

  it("activates the landing for a visitor prompt but not for a passive restored Mock run", async () => {
    api();
    const onActivate = vi.fn();
    const first = render(<AgentEvidence catalog={{ scenarios }} source="mock" onRan={() => {}} onActivate={onActivate} />);
    fireEvent.change(screen.getByRole("combobox", { name: "All prompts" }), { target: { value: "mock-happy-read" } });
    await screen.findByText(/OBO happy path \(read tier\).*finished/i);
    expect(onActivate).toHaveBeenCalledTimes(1);
    first.unmount();
    onActivate.mockClear();
    render(<AgentEvidence catalog={{ scenarios }} source="mock" onRan={() => {}} onActivate={onActivate} />);
    await screen.findByText(/OBO happy path \(read tier\).*finished/i);
    expect(onActivate).not.toHaveBeenCalled();
  });

  it("bridges the pinned phone-sheet Reset into the same Agent Start over event", async () => {
    api();
    render(<App />);
    await screen.findByTestId("wtt-select");
    fireEvent.click(screen.getByTestId("menu-button"));
    await screen.findByTestId("sheet-reset");
    const heard = vi.fn();
    window.addEventListener("lab:top-menu-reset", heard);
    fireEvent.click(screen.getByTestId("sheet-reset"));
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener("lab:top-menu-reset", heard);
  });

  it("Reset clears a Teaching + logs run when the Agent has no turns", async () => {
    const calls = api();
    render(<App />);
    await screen.findByTestId("wtt-select");
    fireEvent.click(screen.getByTestId("tab-teaching"));
    await screen.findByTestId("flow-sim");
    expect(screen.queryByTestId("turn")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "OBO happy path (read tier)" }));
    await waitFor(() => expect(screen.getByTestId("run-result").textContent).toContain("HTTP 200"), { timeout: 6000 });
    fireEvent.click(screen.getByTestId("reset"));
    await waitFor(() => expect(screen.queryByTestId("run-result")).toBeNull());
    expect(calls.filter((c) => c.path === "/api/reset")).toHaveLength(1);
    expect(screen.queryByTestId("turn")).toBeNull();
  });

  it("Reset clears an in-flight Teaching + logs run and keeps its delayed result stale", async () => {
    const calls = api();
    let respond;
    const reply = global.fetch;
    global.fetch = (path, opts) => path === "/api/run"
      ? new Promise((resolve) => { respond = () => resolve({ ok: true, status: 200, json: () => Promise.resolve({ id: "late", ok: true, http: 200, hops: [] }) }); })
      : reply(path, opts);
    render(<App />);
    await screen.findByTestId("wtt-select");
    fireEvent.click(screen.getByTestId("tab-teaching"));
    await screen.findByTestId("flow-sim");
    expect(screen.queryByTestId("turn")).toBeNull();
    fireEvent.change(screen.getByLabelText("Speed"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "OBO happy path (read tier)" }));
    await waitFor(() => expect(respond).toBeTypeOf("function"));
    fireEvent.click(screen.getByTestId("reset"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Reset", exact: true }).disabled).toBe(false));
    expect(screen.getByRole("button", { name: "Simulate" }).disabled).toBe(true); // Reset clears the selected scenario.
    expect(calls.filter((c) => c.path === "/api/reset")).toHaveLength(1);
    await act(async () => { respond(); });
    expect(screen.queryByTestId("run-result")).toBeNull();
    expect(screen.queryByTestId("turn")).toBeNull();
  });

  it("Story starts on Agent + Evidence, and the raw Real frame tour is a separate teaching view", async () => {
    api();
    render(<App />);
    await screen.findByTestId("wtt-select");
    fireEvent.click(screen.getByTestId("tab-real-frames"));
    expect(screen.getByText(/The agent trades the person's ID token/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("tab-agent"));
    fireEvent.click(screen.getByRole("button", { name: "Story" }));
    await screen.findByTestId("story-bar");
    await waitFor(() => expect(document.querySelector('main[aria-label="Agent and Evidence"]')).toBeTruthy());
    expect(document.querySelector('main[aria-label="Agent and Evidence"]').hidden).toBe(false);
    expect(document.querySelector('main[aria-label="Teaching and run logs"]').hidden).toBe(true);
  });

  it("landing runs refresh the existing run record, and Reset clears its target once", async () => {
    const calls = api();
    render(<App />);
    await screen.findByTestId("wtt-select");
    fireEvent.change(screen.getByRole("combobox", { name: "All prompts" }), { target: { value: "mock-happy-read" } });
    await screen.findByText(/OBO happy path \(read tier\).*finished/i);
    await waitFor(() => expect(calls.some((c) => String(c.path).includes("/api/run-observability?runId=r1"))).toBe(true));
    fireEvent.click(screen.getByTestId("tab-teaching"));
    fireEvent.click(screen.getByTestId("reset"));
    await waitFor(() => expect(screen.getByTestId("evidence-starter")).toBeTruthy());
    expect(calls.filter((c) => c.path === "/api/reset")).toHaveLength(1);
    await waitFor(() => expect(calls.filter((c) => String(c.path).startsWith("/api/run-observability") && !String(c.path).includes("runId=")).length).toBeGreaterThan(0));
  });

  it("choosing a prompt from Teaching returns the result to Agent + Evidence", async () => {
    api();
    render(<App />);
    await screen.findByTestId("wtt-select");
    fireEvent.click(screen.getByTestId("tab-teaching"));
    await screen.findByTestId("flow-sim");
    fireEvent.change(screen.getByTestId("wtt-select"), { target: { value: "mock-happy-read" } });
    await screen.findByText(/OBO happy path \(read tier\).*finished/i);
    await waitFor(() => expect(screen.getByTestId("tab-agent").getAttribute("aria-current")).toBe("page"));
    expect(screen.getByTestId("evidence-count").textContent).toBe("1 of 1 hops");
  });

  it("Start over through the pinned top-menu Reset event resets the server and clears the local conversation and evidence", async () => {
    const calls = api();
    render(<AgentEvidence catalog={{ scenarios }} source="mock" onRan={() => {}} />);
    fireEvent.change(screen.getByRole("combobox", { name: "All prompts" }), { target: { value: "mock-happy-read" } });
    await screen.findByText(/OBO happy path \(read tier\).*finished/i);
    fireEvent(window, new CustomEvent("lab:top-menu-reset"));
    await waitFor(() => expect(calls.some((c) => c.path === "/api/reset" && c.opts.method === "POST")).toBe(true));
    expect(screen.getByTestId("evidence-starter")).toBeTruthy();
    expect(screen.queryByTestId("turn")).toBeNull();
  });

  it("Start over ignores a run response that arrives after the reset", async () => {
    let respond;
    const run = { id: "r-late", scenario: "happy-read", ok: true, http: 200, hops: [], evidenceHops: [{ id: "hop-1", n: 1, kind: "sign-in", from: "bff", to: "idp", verdict: "ok", label: "late", source: "mock" }] };
    const calls = [];
    global.fetch = (path, opts = {}) => {
      calls.push({ path, opts });
      if (path === "/api/run") return new Promise((resolve) => { respond = () => resolve({ ok: true, status: 200, json: () => Promise.resolve(run) }); });
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(path === "/api/reset" ? { ok: true } : {}) });
    };
    render(<AgentEvidence catalog={{ scenarios }} source="mock" onRan={() => {}} />);
    fireEvent.change(screen.getByRole("combobox", { name: "All prompts" }), { target: { value: "mock-happy-read" } });
    await waitFor(() => expect(respond).toBeTypeOf("function"));
    fireEvent(window, new CustomEvent("lab:top-menu-reset"));
    await waitFor(() => expect(calls.some((c) => c.path === "/api/reset")).toBe(true));
    await waitFor(() => expect(screen.getByTestId("evidence-starter")).toBeTruthy());
    respond();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByTestId("evidence-starter")).toBeTruthy();
    expect(screen.queryByTestId("turn")).toBeNull();
    expect(screen.getByTestId("evidence-count").textContent).toBe("nothing run yet");
  });

  it("a mode switch ignores the previous mode's late run response", async () => {
    let respond;
    const onRan = vi.fn();
    const run = { id: "r-old", scenario: "happy-read", ok: true, http: 200, hops: [], evidenceHops: [{ n: 1, kind: "sign-in", from: "bff", to: "idp", verdict: "ok" }] };
    global.fetch = (path, opts = {}) => path === "/api/run" ? new Promise((resolve) => { respond = () => resolve({ ok: true, status: 200, json: () => Promise.resolve(run) }); }) : Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) });
    const view = render(<AgentEvidence catalog={{ scenarios }} source="mock" onRan={onRan} />);
    fireEvent.change(screen.getByRole("combobox", { name: "All prompts" }), { target: { value: "mock-happy-read" } });
    await waitFor(() => expect(respond).toBeTypeOf("function"));
    view.rerender(<AgentEvidence catalog={{ scenarios }} source="real" onRan={onRan} />);
    await waitFor(() => expect(screen.getByTestId("evidence-starter")).toBeTruthy());
    respond();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByTestId("turn")).toBeNull();
    expect(screen.getByTestId("evidence-count").textContent).toBe("nothing run yet");
    expect(onRan).not.toHaveBeenCalled();
  });

  it("rebuilds a completed refused Mock result on reload", async () => {
    api({ id: "r-refused", scenario: "happy-read", ok: false, http: 401, hops: [], evidenceHops: [{ n: 1, kind: "gateway-check", from: "bff", to: "gateway", verdict: "deny", response: { status: 401 } }] });
    const first = render(<AgentEvidence catalog={{ scenarios }} source="mock" onRan={() => {}} />);
    fireEvent.change(screen.getByRole("combobox", { name: "All prompts" }), { target: { value: "mock-happy-read" } });
    await screen.findByText(/OBO happy path \(read tier\).*refused/i);
    await waitFor(() => expect(screen.getByTestId("evidence-count").textContent).toBe("1 of 1 hops"));
    expect(JSON.parse(sessionStorage.getItem("agent-run.chat:pf-privilege-obo")).turns[0].status).toBe("done");
    first.unmount();
    render(<AgentEvidence catalog={{ scenarios }} source="mock" onRan={() => {}} />);
    await screen.findByText(/OBO happy path \(read tier\).*refused/i);
    await waitFor(() => expect(screen.getByTestId("evidence-count").textContent).toBe("1 of 1 hops"));
    expect(document.querySelector("[data-testid=verdict-announce]").textContent).toContain("REFUSED");
  });

  it("does not clear a restored refusal when the page learns that its initial mode is Mock", async () => {
    sessionStorage.setItem("agent-run.chat:pf-privilege-obo", JSON.stringify({ v: 1, turns: [{ id: "restored-refusal", said: "Two tokens (actor): garbage actor", status: "done", ucId: "actor-garbage-actor", outcome: "DENY", text: "Two tokens (actor): garbage actor finished: refused. The Evidence column shows the actual result (HTTP 502)." }] }));
    const calls = api({ id: "r-refused", scenario: "actor-garbage-actor", ok: false, http: 502, hops: [], evidenceHops: [{ n: 1, kind: "actor-token", from: "bff", to: "idp", verdict: "ok" }, { n: 2, kind: "token-exchange", from: "bff", to: "idp", verdict: "deny", response: { status: 502 } }] });
    render(<App />);
    await screen.findByText(/Two tokens \(actor\): garbage actor.*refused/i);
    await waitFor(() => expect(screen.getByTestId("evidence-count").textContent).toBe("2 of 2 hops"));
    expect(calls.filter((c) => c.path === "/api/run")).toHaveLength(1);
    expect(screen.getByTestId("turn")).toBeTruthy();
  });

  it("restores a refusal when the catalog and the server mode arrive separately", async () => {
    sessionStorage.setItem("agent-run.chat:pf-privilege-obo", JSON.stringify({ v: 1, turns: [{ id: "restored-refusal", said: "Two tokens (actor): garbage actor", status: "done", ucId: "actor-garbage-actor", outcome: "DENY", text: "Two tokens (actor): garbage actor finished: refused. The Evidence column shows the actual result (HTTP 502)." }] }));
    const pending = {};
    const calls = [];
    global.fetch = (path, opts = {}) => {
      calls.push({ path, opts });
      const body = path === "/api/info" ? { source: "mock", realAvailable: false } : path === "/api/run" ? { id: "r-restored", scenario: "actor-garbage-actor", ok: false, http: 502, evidenceHops: [{ n: 1, kind: "actor-token", from: "bff", to: "idp", verdict: "ok" }, { n: 2, kind: "token-exchange", from: "bff", to: "idp", verdict: "deny" }] } : { scenarios };
      const reply = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
      return path === "/api/info" || path === "/api/catalog" ? new Promise((resolve) => { pending[path] = () => resolve(reply()); }) : reply();
    };
    render(<App />);
    pending["/api/info"]();
    await waitFor(() => expect(pending["/api/catalog"]).toBeTypeOf("function"));
    pending["/api/catalog"]();
    await screen.findByText(/Two tokens \(actor\): garbage actor.*refused/i);
    await waitFor(() => expect(screen.getByTestId("evidence-count").textContent).toBe("2 of 2 hops"));
    expect(calls.filter((c) => c.path === "/api/run")).toHaveLength(1);
  });

  it("keeps completed Mock results on reload but never restores or triggers Real", async () => {
    api();
    const first = render(<AgentEvidence catalog={{ scenarios }} source="mock" onRan={() => {}} />);
    fireEvent.change(screen.getByRole("combobox", { name: "All prompts" }), { target: { value: "mock-happy-read" } });
    await screen.findByText(/OBO happy path \(read tier\).*finished/i);
    expect(sessionStorage.getItem("agent-run.chat:pf-privilege-obo")).toContain("OBO happy path");
    first.unmount();
    render(<AgentEvidence catalog={{ scenarios }} source="mock" onRan={() => {}} />);
    await screen.findByText(/OBO happy path \(read tier\).*finished/i);
    cleanup();
    const calls = api();
    render(<AgentEvidence catalog={{ scenarios: [{ id: "happy-read", label: "Agent-side (Pass Agent Token)" }] }} source="real" onRan={() => {}} />);
    expect(screen.getByTestId("evidence-starter")).toBeTruthy();
    await waitFor(() => expect(calls.filter((c) => c.path === "/api/real/obo/run")).toHaveLength(0));
  });
});
