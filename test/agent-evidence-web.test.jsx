import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, act, within } from "@testing-library/react";
import React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import AgentEvidence from "../web/src/AgentEvidence.jsx";
import App from "../web/src/App.jsx";
import { buildRealEvidence } from "../server/src/evidenceHops.js";
import { outcomeOf } from "../web/src/RealRunRecord.jsx";
import { graphWithRunHops } from "../web/src/agent-run/TopologyView.jsx";
import { stepsOf } from "../web/src/agent-run/flowSteps.js";
import { runToJson } from "../web/src/agent-run/runFile.js";
// Both shells remain mounted; interact with the one that is visible in the browser.
const activeShell = () => within(document.querySelector(".agent-lab-root > div:not([hidden])"));
// Vite turns import.meta.url into a browser URL; the real server projection reads its catalog only for optional validation.
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, readFileSync: (path, encoding) => String(path).endsWith("hop-catalog.json") ? "[]" : actual.readFileSync(path, encoding) };
});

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

describe("Real Evidence secrecy and inferred backend token", () => {
  const secrets = { subject: "SYNTHETIC_ORIGINAL_SUBJECT_MUST_NOT_SERIALIZE", actor: "SYNTHETIC_ORIGINAL_ACTOR_MUST_NOT_SERIALIZE", password: "SYNTHETIC_PASSWORD_MUST_NOT_SERIALIZE" };
  const realRun = (shape) => {
    const who = { n: 1, id: "whoami", state: "ok", summary: "Backend observed it", backend: { subject: "backend-person", actor: { sub: "backend-agent" }, audience: "https://backend.example", scope: "whoami:read", issuer: "https://pf.example", clientId: "backend-client" }, response: { status: 200 } };
    // A hostile legacy response, passed through the real server's projection. The browser is not its secrecy boundary.
    const frames = shape === "agent" ? [
      { n: 1, id: "signin", state: "ok", summary: "Signed in", token: { raw: secrets.subject, claims: { sub: "original-subject" } }, request: { params: [{ name: "password", value: secrets.password }] } },
      { n: 2, id: "door", state: "ok", summary: "Accepted", request: { headers: { Authorization: `Bearer ${secrets.subject}` } } },
    ] : [who];
    return { id: `safe-${shape}`, shape, ok: true, frames, evidenceHops: buildRealEvidence({ shape, frames }) };
  };
  const setup = (shape, run) => {
    global.fetch = (path) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(path === "/api/real/obo/run" ? run : {}) });
    render(<AgentEvidence catalog={{ scenarios }} source="real" />);
    fireEvent.change(screen.getByRole("combobox", { name: "All prompts" }), { target: { value: `real-${shape}` } });
  };
  it("gateway has exactly one backend-only New-token card; Save run withholds unsupported legacy token fields", async () => {
    const run = realRun("gateway");
    setup("gateway", run);
    await screen.findByText(/New token \(backend claims only\)/);
    expect(screen.getByTestId("verdict-banner")).toHaveTextContent("ALLOWED");
    fireEvent.click(screen.getByTestId("evtab-tokens"));
    await waitFor(() => expect(screen.getAllByTestId(/^token-card-/)).toHaveLength(1));
    expect(screen.getByTestId("token-card-1")).toHaveTextContent("New token (backend claims only)");
    expect(screen.getByTestId("token-card-1")).toHaveTextContent("backend-person");
    expect(screen.getByTestId("real-token-secrecy")).toHaveTextContent("Sent tokens are not shown.");
    expect(screen.queryByText("original-subject")).toBeNull();
    expect(screen.queryByTestId("what-changed")?.textContent || "").not.toMatch(/Removed|No new token from the gateway/);
    expect(screen.getByTestId("comparison-unavailable")).toHaveTextContent("Claim comparison unavailable");
    fireEvent.click(screen.getByTestId("tokens-claims-raw"));
    expect(screen.getByTestId("tokens-claims-box")).toHaveAttribute("data-view", "raw");
    const saved = runToJson({ turns: [], hops: run.evidenceHops });
    for (const secret of Object.values(secrets)) expect(saved).not.toContain(secret);
    expect(saved).not.toContain("original-subject");
    expect(JSON.parse(saved).hops.filter((h) => h.title === "New token (backend claims only)")).toHaveLength(1);
  });
  it("renders an expected actor 502 as CONTROL completed in Run record, retaining its actual HTTP status", async () => {
    const run = realRun("actor");
    const genuineFailure = buildRealEvidence({ shape: "actor", frames: [{ n: 1, id: "door", state: "error", request: { method: "POST", url: "https://gateway.example/mcp" }, response: { status: 502 } }] });
    expect(genuineFailure[0].verdict).toBe("error");
    expect(outcomeOf(genuineFailure[0], genuineFailure)).toEqual(["Failed", "bad"]);
    const controlFrame = { n: 6, id: "refused", state: "refused", controlCompleted: true, title: "CONTROL: made-up actor", summary: "Expected refusal", request: { method: "POST", url: "https://gateway.example/mcp", params: [{ name: "X-Actor-Token", value: "<hidden>" }] }, response: { status: 502, error: null } };
    run.frames.push(controlFrame);
    run.evidenceHops = buildRealEvidence({ shape: "actor", frames: run.frames });
    setup("actor", run);
    await waitFor(() => expect(screen.getByTestId("evidence-count").textContent).toBe(`${run.evidenceHops.length} of ${run.evidenceHops.length} hops`));
    fireEvent.click(screen.getByTestId("toggle-run-record"));
    const row = screen.getByTestId(`rr-row-${run.evidenceHops.length}`);
    expect(run.evidenceHops.at(-1).fact).toBe("control completed");
    expect(row.querySelector(".rr__out")).toHaveTextContent("CONTROL completed");
    expect(row.querySelector(".rr__out")).toHaveAttribute("data-state", "ok");
    expect(row).toHaveTextContent("→ 502");
    expect(row).not.toHaveTextContent("Failed");
    await waitFor(() => expect(screen.getByTestId("now-line")).toHaveTextContent("including its deliberate CONTROL refusal"));
  });

  it("a single-character opaque original leaves CONTROL metadata, Agent wording and Run record in agreement", async () => {
    const run = realRun("actor");
    run.ok = true;
    run.frames.push({ n: 6, id: "refused", state: "refused", controlCompleted: true, title: "CONTROL: valid subject with a made-up actor token", summary: "Refused: HTTP 502. PingFederate refused the garbage actor during the gateway's exchange; the gateway did not validate the actor token. The backend was not called.", request: { method: "POST", url: "https://gateway.example/mcp" }, response: { status: 502, error: null } });
    run.evidenceHops = buildRealEvidence(run);
    setup("actor", run);
    await waitFor(() => expect(screen.getByTestId("evidence-count").textContent).toBe(`${run.evidenceHops.length} of ${run.evidenceHops.length} hops`));
    await waitFor(() => expect(screen.getByTestId("now-line")).toHaveTextContent("including its deliberate CONTROL refusal"));
    fireEvent.click(screen.getByTestId("toggle-run-record"));
    const row = screen.getByTestId(`rr-row-${run.evidenceHops.length}`);
    expect(row).toHaveTextContent("CONTROL completed");
    expect(row).toHaveTextContent("→ 502");
    expect(run.evidenceHops.at(-1)).toMatchObject({ verdict: "ok", fact: "control completed" });
  });

  it("a direct actor 401 refusal remains CONTROL but never reads as a completed run", async () => {
    const run = realRun("actor");
    run.ok = false;
    run.frames.push({ n: 6, id: "refused", state: "refused", controlCompleted: false, title: "CONTROL: valid subject with a made-up actor token", summary: "Direct 401, not the expected exchange 502", request: { method: "POST", url: "https://gateway.example/mcp" }, response: { status: 401, error: "unauthorized" } });
    run.evidenceHops = buildRealEvidence(run);
    setup("actor", run);
    await waitFor(() => expect(screen.getByTestId("evidence-count").textContent).toBe(`${run.evidenceHops.length} of ${run.evidenceHops.length} hops`));
    expect(screen.getByTestId("now-line")).not.toHaveTextContent("Run completed");
    expect(screen.getByTestId("now-line")).not.toHaveTextContent("deliberate CONTROL refusal");
    fireEvent.click(screen.getByTestId("toggle-run-record"));
    const row = screen.getByTestId(`rr-row-${run.evidenceHops.length}`);
    expect(row).toHaveTextContent("unexpected refusal");
    expect(row).toHaveTextContent("→ 401");
    expect(row.querySelector(".rr__out")).toHaveTextContent("Refused");
    expect(row).not.toHaveTextContent("CONTROL completed");
  });

  it("an operational Real failure stays an error everywhere, never a policy denial", async () => {
    const run = realRun("actor");
    run.ok = false;
    run.frames = [{ n: 3, id: "actor-grant", state: "error", title: "Actor issuance failed", summary: "Issuer replied HTTP 500", request: { method: "POST", url: "https://pf.example/as/token.oauth2" }, response: { status: 500 } }];
    run.evidenceHops = buildRealEvidence({ shape: "actor", frames: run.frames });
    setup("actor", run);
    await screen.findByText(/finished with an error: HTTP 500/);
    expect(screen.getByTestId("turn-answer-text")).not.toHaveTextContent("refused");
    expect(screen.getByTestId("turn-answer-text").parentElement).not.toHaveTextContent("DENY");
    await waitFor(() => expect(screen.getByTestId("verdict-announce")).toHaveTextContent("ERROR"));
    expect(screen.getByTestId("verdict-announce")).not.toHaveTextContent("DENY");
    fireEvent.click(screen.getByRole("button", { name: "Console view" }));
    await waitFor(() => expect(screen.getByTestId("console-progress-status")).toHaveTextContent("operational failure"));
    expect(screen.getByTestId("now-line")).toHaveTextContent(/Run failed/i);
    expect(screen.getByTestId("now-line")).not.toHaveTextContent(/refused|stopped/i);
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    await waitFor(() => expect(screen.getByTestId("agent-status")).toHaveTextContent("Failed (operational error)"));
    expect(screen.getByTestId("agent-status")).not.toHaveTextContent(/Ready|Refused/);
  });

  it("an operational failure without an HTTP response does not invent a status", async () => {
    const run = realRun("actor");
    run.ok = false;
    run.frames = [{ n: 3, id: "actor-grant", state: "error", title: "Actor issuance failed", summary: "Issuer returned an invalid token", request: { method: "POST", url: "https://pf.example/as/token.oauth2" } }];
    run.evidenceHops = buildRealEvidence({ shape: "actor", frames: run.frames });
    setup("actor", run);
    await screen.findByText(/finished with an error\. The Evidence column shows the operational failure/);
    expect(screen.getByTestId("turn-answer-text")).not.toHaveTextContent(/HTTP \d+/);
    await waitFor(() => expect(screen.getByTestId("agent-status")).toHaveTextContent("Failed (operational error)"));
  });

  it("folded and floating Agent presentations keep the operational-error label", async () => {
    const run = realRun("actor");
    run.ok = false;
    run.frames = [{ n: 3, id: "actor-grant", state: "error", title: "Actor issuance failed", request: { method: "POST", url: "https://pf.example/as/token.oauth2" } }];
    run.evidenceHops = buildRealEvidence({ shape: "actor", frames: run.frames });
    setup("actor", run);
    await screen.findByText(/finished with an error\. The Evidence column shows the operational failure/);
    fireEvent.click(screen.getByRole("button", { name: "Fold the agent" }));
    await waitFor(() => expect(within(screen.getByTestId("agent-fold")).getByText("Failed (operational error)")).toBeInTheDocument());
    expect(screen.getByTestId("agent-fold")).not.toHaveTextContent("Refused");
    fireEvent.click(screen.getByRole("button", { name: /Show the agent —/ }));
    fireEvent.click(screen.getByRole("button", { name: "Float the agent over the page" }));
    await waitFor(() => expect(within(screen.getByTestId("agent-away")).getByText("Failed (operational error)")).toBeInTheDocument());
    expect(screen.getByTestId("agent-away")).not.toHaveTextContent("Refused");
    expect(screen.getByTestId("agent-away").querySelector("button")).toHaveAccessibleName(/Failed \(operational error\)/);
    await waitFor(() => expect(screen.getByTestId("agent-status")).toHaveTextContent("Failed (operational error)"));
  });

  it("a popped-out Agent also keeps the operational-error label and accessible name", async () => {
    const frame = document.createElement("iframe");
    document.body.appendChild(frame);
    const originalOpen = window.open;
    const childWindow = { document: frame.contentDocument, closed: false, focus: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), close: vi.fn() };
    const mockedOpen = vi.spyOn(window, "open").mockReturnValue(childWindow);
    const run = realRun("actor");
    run.ok = false;
    run.frames = [{ n: 3, id: "actor-grant", state: "error", title: "Actor issuance failed", request: { method: "POST", url: "https://pf.example/as/token.oauth2" } }];
    run.evidenceHops = buildRealEvidence({ shape: "actor", frames: run.frames });
    setup("actor", run);
    await screen.findByText(/finished with an error\. The Evidence column shows the operational failure/);
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    fireEvent.click(screen.getByRole("button", { name: "Open the agent in its own window" }));
    const childStatus = frame.contentDocument.querySelector('[data-testid="agent-status"]');
    await waitFor(() => expect(childStatus.textContent).toBe("Failed (operational error)"));
    expect(childStatus.textContent).not.toContain("Refused");
    await waitFor(() => expect(within(screen.getByTestId("agent-away")).getByText("Failed (operational error)")).toBeInTheDocument());
    expect(screen.getByTestId("agent-away").querySelector("button")).toHaveAccessibleName(/Failed \(operational error\)/);
    // Native Chromium verifies a later child-document update; jsdom observers
    // are not consistent across a synthetic iframe's separate document.
    cleanup();
    expect(window.open).toBe(mockedOpen);
    window.open = originalOpen;
    mockedOpen.mockRestore();
    expect(window.open).toBe(originalOpen);
    frame.remove();
  });

  it("ordinary Mock Pass Agent Token does not add an unavailable replacement comparison", async () => {
    api();
    render(<AgentEvidence catalog={{ scenarios }} source="mock" onRan={() => {}} />);
    fireEvent.change(screen.getByRole("combobox", { name: "All prompts" }), { target: { value: "mock-happy-read" } });
    await screen.findByText(/finished: allowed/);
    fireEvent.click(screen.getByTestId("evtab-tokens"));
    expect(screen.getByText("This scenario makes no gateway replacement-token comparison.")).toBeTruthy();
    expect(screen.queryByTestId("mock-what-changed")).toBeNull();
    expect(screen.queryByTestId("comparison-unavailable")).toBeNull();
  });

  it("a Mock refusal keeps its existing refusal wording", async () => {
    api({ id: "mock-denied", scenario: "happy-read", ok: false, http: 500, hops: [], evidenceHops: [{ n: 1, kind: "gateway-check", from: "gateway", to: "privilege", verdict: "deny", title: "Explicit deny", response: { status: 500 } }] });
    render(<AgentEvidence catalog={{ scenarios }} source="mock" onRan={() => {}} />);
    fireEvent.change(screen.getByRole("combobox", { name: "All prompts" }), { target: { value: "mock-happy-read" } });
    await screen.findByText(/finished: refused/);
    await waitFor(() => expect(screen.getByTestId("verdict-announce")).toHaveTextContent("REFUSED"));
  });

  it("two-token runs get one New token and no issued tokens; Agent-side has no replacement; diagrams name inferred hops", async () => {
    for (const shape of ["actor", "agent"]) {
      const run = realRun(shape);
      cleanup(); setup(shape, run);
      await screen.findByTestId("evidence-count");
      await waitFor(() => expect(screen.getByTestId("evidence-count").textContent).toBe(`${run.evidenceHops.length} of ${run.evidenceHops.length} hops`));
      expect(screen.getByTestId("now-line")).toHaveAttribute("data-state", "done");
      await waitFor(() => expect(screen.getByTestId("now-line")).toHaveTextContent("steps ran"));
      expect(screen.getByTestId("now-line")).not.toHaveTextContent("including its deliberate CONTROL refusal");
      fireEvent.click(screen.getByTestId("evtab-tokens"));
      await waitFor(() => expect(screen.queryAllByTestId(/^token-card-/)).toHaveLength(1));
      if (shape === "agent") {
        expect(screen.getByTestId("token-card-1")).toHaveTextContent("No new token from the gateway");
        expect(screen.queryByText(/New token \(backend claims only\)/)).toBeNull();
      }
    }
    const run = realRun("gateway");
    cleanup(); setup("gateway", run);
    await screen.findByText(/New token \(backend claims only\)/);
    expect(screen.getByTestId("evpanel").textContent).toContain("inferred");
    const source = JSON.stringify(run.evidenceHops);
    expect(source).not.toContain(secrets.subject);
    const whoami = run.evidenceHops.find((hop) => hop.basis === "backend whoami reply observed; no token decode");
    expect(stepsOf(run.evidenceHops)).toContain(whoami, "Flow retains the observed whoami interaction");
    expect(graphWithRunHops(null, run.evidenceHops)).toBeNull();
    expect(run.evidenceHops.filter((hop) => hop.from !== hop.to && hop.verdict !== "skip")).toContain(whoami, "Topology retains it too");
    const inferred = run.evidenceHops.find((hop) => hop.title === "Gateway → PingFederate: inferred exchange");
    expect(inferred.request).toEqual({});
    expect(inferred.note).toContain("no gateway exchange request, reply");
  });
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("pfo.mode", "mock");
  sessionStorage.clear();
  // This suite covers the Details surface; the separate conversion suite covers the Console landing.
  sessionStorage.setItem("agentRun.console:pf-privilege-obo", JSON.stringify("details"));
});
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
    fireEvent.click(activeShell().getByTestId("menu-button"));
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
    fireEvent.click(activeShell().getByTestId("nav-teaching"));
    await screen.findByTestId("flow-sim");
    expect(screen.queryByTestId("turn")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "OBO happy path (read tier)" }));
    await waitFor(() => expect(screen.getByTestId("run-result").textContent).toContain("HTTP 200"), { timeout: 6000 });
    fireEvent.click(activeShell().getByTestId("reset"));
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
    fireEvent.click(activeShell().getByTestId("nav-teaching"));
    await screen.findByTestId("flow-sim");
    expect(screen.queryByTestId("turn")).toBeNull();
    fireEvent.change(document.querySelector(".agent-lab-root > div:not([hidden]) select#speed"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "OBO happy path (read tier)" }));
    await waitFor(() => expect(respond).toBeTypeOf("function"));
    fireEvent.click(activeShell().getByTestId("reset"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Reset", exact: true }).disabled).toBe(false));
    expect(screen.getByRole("button", { name: "Simulate" }).disabled).toBe(true); // Reset clears the selected scenario.
    expect(calls.filter((c) => c.path === "/api/reset")).toHaveLength(1);
    await act(async () => { respond(); });
    expect(screen.queryByTestId("run-result")).toBeNull();
    expect(screen.queryByTestId("turn")).toBeNull();
  });

  it("Story starts on Console, and the raw Real frame tour is a separate teaching view", async () => {
    api();
    render(<App />);
    await screen.findByTestId("wtt-select");
    fireEvent.click(activeShell().getByTestId("nav-real"));
    expect(screen.getByText(/The agent trades the person's ID token/)).toBeTruthy();
    fireEvent.click(activeShell().getByTestId("nav-agent"));
    fireEvent.click(activeShell().getByTestId("story-toggle-story"));
    await waitFor(() => expect(document.querySelector('main[aria-label="Teaching and run logs"]').hidden).toBe(true));
    await screen.findByTestId("story-bar");
    expect(await screen.findByTestId("console-view")).toBeTruthy();
    expect(document.querySelector('main[aria-label="Teaching and run logs"]').hidden).toBe(true);
  });

  it("landing runs refresh the existing run record, and Reset clears its target once", async () => {
    const calls = api();
    render(<App />);
    await screen.findByTestId("wtt-select");
    fireEvent.change(screen.getByRole("combobox", { name: "All prompts" }), { target: { value: "mock-happy-read" } });
    await screen.findByText(/OBO happy path \(read tier\).*finished/i);
    await waitFor(() => expect(calls.some((c) => String(c.path).includes("/api/run-observability?runId=r1"))).toBe(true));
    fireEvent.click(activeShell().getByTestId("nav-teaching"));
    fireEvent.click(activeShell().getByTestId("reset"));
    await waitFor(() => expect(screen.getByTestId("evidence-starter")).toBeTruthy());
    expect(calls.filter((c) => c.path === "/api/reset")).toHaveLength(1);
    await waitFor(() => expect(calls.filter((c) => String(c.path).startsWith("/api/run-observability") && !String(c.path).includes("runId=")).length).toBeGreaterThan(0));
  });

  it("choosing a prompt from Teaching returns the result to Agent + Evidence", async () => {
    api();
    render(<App />);
    await screen.findByTestId("wtt-select");
    fireEvent.click(activeShell().getByTestId("nav-teaching"));
    await screen.findByTestId("flow-sim");
    fireEvent.change(screen.getByTestId("wtt-select"), { target: { value: "mock-happy-read" } });
    await screen.findByText(/OBO happy path \(read tier\).*finished/i);
    await waitFor(() => expect(activeShell().getByTestId("nav-agent").getAttribute("aria-current")).toBe("page"));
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
