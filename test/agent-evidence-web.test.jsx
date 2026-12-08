import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import React from "react";
import AgentEvidence from "../web/src/AgentEvidence.jsx";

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
    const body = path === "/api/run" ? run : path === "/api/real/obo/run" ? { id: "real-1", shape: "agent", evidenceHops: [realHop], frames: [] } : path === "/api/real/obo" ? { configured: false, shapes: {} } : path === "/api/reset" ? { ok: true } : {};
    const status = path === "/api/run" || path === "/api/real/obo/run" ? 200 : path === "/api/reset" ? 200 : 200;
    return Promise.resolve({ ok: true, status, json: () => Promise.resolve(body) });
  };
  return calls;
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => cleanup());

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
    const record = screen.getByTestId("toggle-run-record");
    expect(record.getAttribute("aria-pressed")).toBe("false");
    expect(onRan).toHaveBeenCalledWith("r1");
  });

  it("Start over resets the server and clears the local conversation and evidence", async () => {
    const calls = api();
    render(<AgentEvidence catalog={{ scenarios }} source="mock" onRan={() => {}} />);
    fireEvent.change(screen.getByRole("combobox", { name: "All prompts" }), { target: { value: "mock-happy-read" } });
    await screen.findByText(/OBO happy path \(read tier\).*finished/i);
    fireEvent.click(screen.getByRole("button", { name: /Start over/i }));
    await waitFor(() => expect(calls.some((c) => c.path === "/api/reset" && c.opts.method === "POST")).toBe(true));
    expect(screen.getByTestId("evidence-starter")).toBeTruthy();
    expect(screen.queryByTestId("turn")).toBeNull();
  });

  it("keeps completed Mock results on reload but never restores or triggers Real", async () => {
    api();
    const first = render(<AgentEvidence catalog={{ scenarios }} source="mock" onRan={() => {}} />);
    fireEvent.change(screen.getByRole("combobox", { name: "All prompts" }), { target: { value: "mock-happy-read" } });
    await screen.findByText(/OBO happy path \(read tier\).*finished/i);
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
