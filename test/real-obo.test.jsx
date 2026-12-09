import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within, act } from "@testing-library/react";
import React from "react";
import App from "../web/src/App.jsx";
const activeShell = () => within(document.querySelector(".agent-lab-root > div:not([hidden])"));
import RealObo from "../web/src/RealObo.jsx";
import { setJsonView } from "../web/src/components/JsonPane.jsx";

beforeAll(() => {
  global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  global.DOMMatrixReadOnly = class { constructor() {} };
  if (!HTMLElement.prototype.hasPointerCapture) HTMLElement.prototype.hasPointerCapture = () => false;
  if (!HTMLElement.prototype.releasePointerCapture) HTMLElement.prototype.releasePointerCapture = () => {};
  if (!window.matchMedia) window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
});
afterEach(() => { cleanup(); setJsonView("raw"); });

const CONFIG = { configured: true, shapes: { agent: true, gateway: true, actor: true }, user: "demo-person", issuerHost: "pf.example", doors: {} };
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const jwt = (payload) => `${b64({ alg: "none", typ: "JWT" })}.${b64(payload)}.`;
const SUBJECT = jwt({ sub: "demo-person", act: { sub: "agent-client" } });
const ACTOR = jwt({ sub: "agent-client" });
const token = (kind, raw) => ({ kind, raw, header: { alg: "none", typ: "JWT" }, claims: JSON.parse(Buffer.from(raw.split(".")[1], "base64url").toString()), note: "Decoded without verifying its signature." });
const actorRun = () => ({
  ...RUN,
  shape: "actor",
  frames: [
    ...RUN.frames.slice(0, 2),
    { n: 3, id: "actor-grant", title: "Issue the actor token (client credentials)", state: "ok", ms: 20, summary: "Actor token issued: sub = agent-client, no act.", request: { method: "POST", url: "pf.example/as/token.oauth2", params: [{ name: "resource", value: "https://gw.example/app/mcp" }, { name: "scope", value: "mcp" }] }, response: { status: 200 }, token: token("actor access token", ACTOR), note: "The actor is the agent's own client-credentials token; PingFederate validates it during the gateway's exchange, not the gateway. This is not a SPIRE workload identity." },
    { n: 4, id: "door", title: "Call the gateway with subject and actor tokens", state: "ok", ms: 30, summary: "Accepted: HTTP 200 with whoami.", request: { method: "POST", url: "gw.example/app/mcp", params: [{ name: "Authorization", value: "<hidden>" }, { name: "X-Actor-Token", value: "<hidden>" }, { name: "X-Actor-Token-Type", value: "urn:ietf:params:oauth:token-type:access_token" }] }, response: { status: 200 }, spec: [] },
    { n: 5, id: "whoami", title: "Ask the backend who it saw (whoami)", state: "ok", ms: 30, summary: "The backend verified.", request: { method: "POST", url: "gw.example/app/mcp", params: [{ name: "X-Actor-Token", value: "<hidden>" }] }, response: { status: 200 }, backend: { subject: "demo-person", actor: { sub: "agent-client", act: { sub: "agent-client" } } }, spec: [] }
  ]
});
const RUN = {
  shape: "agent", ok: true, ms: 1234, at: "2026-11-22T00:00:00Z", user: "demo-person",
  frames: [
    { n: 1, id: "signin", title: "Sign in as the person", state: "ok", ms: 800, summary: "Signed in. The original ID token and its claims stay server-side.", request: { method: "POST", url: "pf.example/as/authorization.oauth2", params: [{ name: "password", value: "<not shown>" }] }, response: { status: 200 }, token: token("ID token", SUBJECT), spec: [] },
    { n: 2, id: "exchange", title: "Exchange for an access token (RFC 8693)", state: "ok", ms: 90, summary: "Access token issued.", request: { method: "POST", url: "pf.example/as/token.oauth2", params: [{ name: "audience", value: "https://gw.example/app/mcp" }, { name: "actor_token", value: "not sent" }] }, response: { status: 200 }, token: token("access token", SUBJECT), spec: [{ ref: "RFC 8693 §4.1", note: "act names the current actor." }] },
    { n: 3, id: "door", title: "Call the door with that token", state: "ok", ms: 300, summary: "Accepted: HTTP 200 with 3 tools.", request: { method: "POST", url: "gw.example/app/mcp", params: [] }, response: { status: 200, tools: ["A", "B", "C"] }, inferred: "Privilege is configured to check the audience.", spec: [] },
    { n: 4, id: "refused", title: "Try the same call with a made-up token", state: "refused", controlCompleted: true, ms: 60, summary: "Refused: HTTP 401 with a WWW-Authenticate challenge.", request: { method: "POST", url: "gw.example/app/mcp", params: [] }, response: { status: 401, challenge: { present: true } }, spec: [{ ref: "RFC 9110 §15.5.2", note: "A 401 carries a challenge." }] },
  ],
};

function mockFetch({ cfg = CONFIG, run = RUN, runStatus = 200, source = "real" } = {}) {
  const calls = [];
  global.fetch = (path, opts) => {
    calls.push({ path, body: opts?.body ? JSON.parse(opts.body) : null });
    const j = (body, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
    if (path === "/api/real/obo") return j(cfg);
    if (path === "/api/real/obo/run") return j(runStatus === 200 ? run : { error: "a run is already in progress" }, runStatus);
    if (path === "/api/info") return j({ source, realAvailable: true, realReason: "" });
    if (path === "/api/catalog") return j({ steps: [], scenarios: [{ id: "happy-read", label: "Happy", tool: "T", scope: "mcp", expect: "allow" }], issues: [], does: [], cant: [] });
    return j({}, 404);
  };
  return calls;
}

describe("Real OBO page", () => {
  it("top-menu Reset clears a raw Real run even when the Agent has no turns", async () => {
    const calls = mockFetch();
    render(<App />);
    await screen.findByTestId("wtt-select");
    fireEvent.click(activeShell().getByTestId("nav-real"));
    await screen.findByTestId("real-obo-run");
    expect(screen.queryByTestId("turn")).toBeNull();
    fireEvent.click(screen.getByTestId("real-obo-run"));
    await screen.findByTestId("real-obo-frames");
    fireEvent.click(activeShell().getByTestId("reset"));
    await waitFor(() => expect(screen.queryByTestId("real-obo-frames")).toBeNull());
    expect(calls.filter((c) => c.path === "/api/reset")).toHaveLength(1);
  });

  it("top-menu Reset ignores an in-flight raw Real response when the Agent has no turns", async () => {
    const calls = mockFetch();
    let respond;
    const reply = global.fetch;
    global.fetch = (path, opts) => path === "/api/real/obo/run"
      ? new Promise((resolve) => { respond = () => resolve({ ok: true, status: 200, json: () => Promise.resolve(RUN) }); })
      : reply(path, opts);
    render(<App />);
    await screen.findByTestId("wtt-select");
    fireEvent.click(activeShell().getByTestId("nav-real"));
    await screen.findByTestId("real-obo-run");
    fireEvent.click(screen.getByTestId("real-obo-run"));
    await waitFor(() => expect(screen.getByTestId("real-obo-run").disabled).toBe(true));
    expect(screen.queryByTestId("turn")).toBeNull();
    fireEvent.click(activeShell().getByTestId("reset"));
    await waitFor(() => expect(screen.getByTestId("real-obo-run").disabled).toBe(false));
    expect(calls.filter((c) => c.path === "/api/reset")).toHaveLength(1);
    await act(async () => { respond(); });
    expect(screen.queryByTestId("real-obo-frames")).toBeNull();
    expect(screen.queryByTestId("real-obo-error")).toBeNull();
    expect(screen.queryByTestId("turn")).toBeNull();
  });

  it("runs the chosen shape and shows numbered frames with their state", async () => {
    const calls = mockFetch();
    render(<RealObo />);
    await waitFor(() => expect(screen.getByText(/Signing in as demo-person/)).toBeTruthy());
    fireEvent.click(screen.getByTestId("real-obo-run"));
    await waitFor(() => expect(screen.getByTestId("real-obo-frames")).toBeTruthy());
    expect(calls.find((c) => c.path === "/api/real/obo/run").body).toEqual({ shape: "agent", refusal: true });
    for (const n of [1, 2, 3, 4]) expect(screen.getByTestId(`frame-${n}`)).toBeTruthy();
    expect(within(screen.getByTestId("frame-4")).getByText("CONTROL completed")).toBeTruthy();
    expect(screen.getByTestId("frame-3").textContent).toMatch(/3 tools/);
  });

  it("switching shape and unticking the refusal changes what is asked for", async () => {
    const calls = mockFetch();
    render(<RealObo />);
    await waitFor(() => expect(screen.getByRole("button", { name: /Gateway OBO/ })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Gateway OBO/ }));
    fireEvent.click(screen.getByLabelText(/CONTROL: try a made-up token/));
    fireEvent.click(screen.getByTestId("real-obo-run"));
    await waitFor(() => expect(calls.some((c) => c.path === "/api/real/obo/run")).toBe(true));
    expect(calls.find((c) => c.path === "/api/real/obo/run").body).toEqual({ shape: "gateway", refusal: false });
  });

  it("a direct CONTROL refusal cannot produce the completed-control message", async () => {
    const direct = { ...RUN, ok: false, frames: RUN.frames.map((frame) => frame.id === "refused" ? { ...frame, controlCompleted: false, response: { status: 401, error: "unauthorized" } } : frame) };
    mockFetch({ run: direct });
    render(<RealObo />);
    await waitFor(() => expect(screen.getByTestId("real-obo-run")).toBeTruthy());
    fireEvent.click(screen.getByTestId("real-obo-run"));
    await screen.findByTestId("real-obo-frames");
    expect(screen.getByTestId("real-run-completion")).toHaveTextContent("Run finished with a failure");
    expect(screen.getByTestId("real-run-completion")).not.toHaveTextContent("including its CONTROL");
    expect(screen.queryByText(/including its CONTROL/)).toBeNull();
  });

  it("a genuine door refusal is not labelled as the deliberate CONTROL", async () => {
    const doorRefusal = { ...RUN, refusal: false, ok: false, frames: RUN.frames.slice(0, 3).map((frame) => frame.id === "door" ? { ...frame, state: "refused", summary: "The door refused the token: HTTP 403.", response: { status: 403 } } : frame) };
    mockFetch({ run: doorRefusal });
    render(<RealObo />);
    await waitFor(() => expect(screen.getByTestId("real-obo-run")).toBeTruthy());
    fireEvent.click(screen.getByTestId("real-obo-run"));
    await screen.findByTestId("real-obo-frames");
    expect(within(screen.getByTestId("frame-3")).getByText("refused", { exact: true })).toBeTruthy();
    expect(screen.queryByText(/CONTROL: expected refusal/)).toBeNull();
    expect(screen.getByTestId("real-run-completion")).toHaveTextContent("Run finished with a failure");
  });

  it("a successful run without the optional CONTROL does not claim one occurred", async () => {
    const withoutControl = { ...RUN, frames: RUN.frames.slice(0, 3) };
    const calls = mockFetch({ run: withoutControl });
    render(<RealObo />);
    await waitFor(() => expect(screen.getByTestId("real-obo-run")).toBeTruthy());
    fireEvent.click(screen.getByLabelText(/CONTROL: try a made-up token/));
    fireEvent.click(screen.getByTestId("real-obo-run"));
    const result = await screen.findByTestId("real-obo-frames");
    const completion = await screen.findByTestId("real-run-completion");
    expect(result.textContent).not.toContain("including its CONTROL");
    expect(completion).toHaveTextContent("Run completed");
    expect(calls.find((c) => c.path === "/api/real/obo/run").body.refusal).toBe(false);
  });

  it("opening a frame shows the issued token Encoded/Decoded and keeps parameters and spec notes", async () => {
    mockFetch();
    render(<RealObo />);
    await waitFor(() => expect(screen.getByTestId("real-obo-run")).toBeTruthy());
    fireEvent.click(screen.getByTestId("real-obo-run"));
    await waitFor(() => expect(screen.getByTestId("frame-2")).toBeTruthy());
    fireEvent.click(screen.getByTestId("frame-2"));
    const detail = await waitFor(() => screen.getByTestId("frame-detail"));
    expect(detail.textContent).toMatch(/actor_token/);
    expect(detail.textContent).toMatch(/not sent/);
    expect(detail.textContent).toMatch(/RFC 8693 §4\.1/);
    expect(detail.textContent).not.toMatch(/sha256\/8 ffff0000/);
    expect(screen.getByTestId("frame-token")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Encoded", exact: true })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Decoded", exact: true }));
    expect(screen.getByRole("button", { name: "Decoded", exact: true })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("frame-token-claims").textContent).toContain("demo-person");
    expect(detail.textContent).not.toMatch(/Hidden before serialization/);
  });

  it("a frame that carries an inference says it was inferred", async () => {
    mockFetch();
    render(<RealObo />);
    await waitFor(() => expect(screen.getByTestId("real-obo-run")).toBeTruthy());
    fireEvent.click(screen.getByTestId("real-obo-run"));
    await waitFor(() => expect(screen.getByTestId("frame-3")).toBeTruthy());
    fireEvent.click(screen.getByTestId("frame-3"));
    expect((await waitFor(() => screen.getByTestId("frame-inferred"))).textContent).toMatch(/Inferred, not reported/);
  });

  it("an unconfigured shape is disabled and the reason is shown", async () => {
    mockFetch({ cfg: { configured: false, reason: "Real is not configured. Set PFO_OBO_ISSUER", shapes: { agent: false, gateway: false } } });
    render(<RealObo />);
    await waitFor(() => expect(screen.getByTestId("real-obo-unconfigured")).toBeTruthy());
    expect(screen.getByTestId("real-obo-run").disabled).toBe(true);
    expect(screen.getByRole("button", { name: /Agent-side/ }).disabled).toBe(true);
  });

  it("Two tokens (actor) shows its distinct actor token, keeps header names and hides the made-up control", async () => {
    const calls = mockFetch({ run: actorRun() });
    render(<RealObo />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Two tokens (actor)" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Two tokens (actor)" }));
    expect(screen.getByText(/same PingFederate client gets an actor token/).textContent).toMatch(/no may-act rule/);
    expect(screen.getByText(/same PingFederate client gets an actor token/).textContent).toMatch(/SPIRE actors and a raw user token as subject are outside/);
    expect(screen.getByLabelText(/garbage actor/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("real-obo-run"));
    await waitFor(() => expect(screen.getByTestId("real-obo-frames")).toBeTruthy());
    expect(calls.find((c) => c.path === "/api/real/obo/run").body).toEqual({ shape: "actor", refusal: true });
    fireEvent.click(screen.getByTestId("frame-3"));
    await screen.findByTestId("frame-token");
    expect(screen.getByTestId("frame-token").textContent).toContain("actor access token");
    expect(screen.getByTestId("frame-detail").textContent).toContain(ACTOR);
    expect(screen.getByTestId("frame-detail").textContent).not.toMatch(/not-a-valid-token/);
    fireEvent.click(screen.getByRole("button", { name: "Decoded", exact: true }));
    expect(screen.getByTestId("frame-token-claims").textContent).toContain("agent-client");
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
    fireEvent.click(screen.getByTestId("frame-4"));
    await waitFor(() => expect(screen.getByTestId("frame-params").textContent).toContain("X-Actor-Token"));
    expect(screen.getByTestId("frame-params").textContent).toContain("X-Actor-Token-Type");
    expect(screen.getByTestId("frame-detail").textContent).toMatch(/urn:ietf:params:oauth:token-type:access_token/);
  });

  it("Where to look is an honest dated snapshot with per-flow PingFederate instructions, not a live read", async () => {
    mockFetch({ cfg: { ...CONFIG, pingFederate: { address: "https://pf.example", adminAccess: "Use the lab PF administrator.", policy: "aiDemoPfGwOboPolicy", clients: ["pf-route-c-test", "privilege-gw-obo"] } } });
    render(<RealObo />);
    await waitFor(() => expect(screen.getByTestId("real-obo-run")).toBeTruthy());
    const where = screen.getByLabelText("Where to look");
    expect(where.textContent).toContain("snapshot 2026-12-08");
    expect(where.textContent).toContain("https://console.privilege.pingone.com");
    expect(within(where).getByTestId("privilege-snapshot").textContent).toContain("opensearch:admin");
    expect(within(where).getByTestId("privilege-snapshot").textContent).toContain("9 tools");
    expect(within(where).getByTestId("pf-lookup").textContent).toContain("aiDemoPfGwOboPolicy");
    expect(within(where).getByTestId("pf-lookup").textContent).toContain("https://pf.example");
    fireEvent.click(within(where).getByTestId("pf-lookup-raw"));
    expect(within(where).getByTestId("pf-lookup-box")).toHaveAttribute("data-view", "raw");
  });

  it("a refused run request shows the server's reason", async () => {
    mockFetch({ runStatus: 409 });
    render(<RealObo />);
    await waitFor(() => expect(screen.getByTestId("real-obo-run")).toBeTruthy());
    fireEvent.click(screen.getByTestId("real-obo-run"));
    await waitFor(() => expect(screen.getByTestId("real-obo-error").textContent).toMatch(/already in progress/));
  });
});

describe("Real OBO page: state handling", () => {
  it("starts on the first configured shape (a lab with only the gateway door)", async () => {
    const calls = mockFetch({ cfg: { ...CONFIG, shapes: { agent: false, gateway: true } } });
    render(<RealObo />);
    await waitFor(() => expect(screen.getByRole("button", { name: /Gateway OBO/ }).getAttribute("aria-pressed")).toBe("true"));
    fireEvent.click(screen.getByTestId("real-obo-run"));
    await waitFor(() => expect(calls.some((c) => c.path === "/api/real/obo/run")).toBe(true));
    expect(calls.find((c) => c.path === "/api/real/obo/run").body.shape).toBe("gateway");
  });

  it("switching shape clears the previous run, so a result is never shown under the wrong shape", async () => {
    mockFetch();
    render(<RealObo />);
    await waitFor(() => expect(screen.getByTestId("real-obo-run")).toBeTruthy());
    fireEvent.click(screen.getByTestId("real-obo-run"));
    await waitFor(() => expect(screen.getByTestId("real-obo-frames")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Gateway OBO/ }));
    expect(screen.queryByTestId("real-obo-frames")).toBeNull();
  });

  it("reset invalidates a late response without restoring frames or the observability target", async () => {
    let respond;
    const onRan = vi.fn();
    mockFetch();
    const ok = global.fetch;
    global.fetch = (path, opts) => path === "/api/real/obo/run"
      ? new Promise((resolve) => { respond = () => resolve({ ok: true, status: 200, json: () => Promise.resolve(RUN) }); })
      : ok(path, opts);
    const ended = vi.fn();
    window.addEventListener("pfo:run-end", ended);
    render(<RealObo onRan={onRan} />);
    await waitFor(() => expect(screen.getByTestId("real-obo-run")).toBeTruthy());
    fireEvent.click(screen.getByTestId("real-obo-run"));
    await waitFor(() => expect(screen.getByTestId("real-obo-run").disabled).toBe(true));
    fireEvent(window, new CustomEvent("pfo:reset"));
    await waitFor(() => expect(screen.getByTestId("real-obo-run").disabled).toBe(false));
    await act(async () => { respond(); });
    expect(screen.queryByTestId("real-obo-frames")).toBeNull();
    expect(screen.queryByTestId("real-obo-error")).toBeNull();
    expect(onRan).not.toHaveBeenCalled();
    expect(ended).not.toHaveBeenCalled();
    window.removeEventListener("pfo:run-end", ended);
  });

  it("a request that cannot reach the lab shows an error and the button works again", async () => {
    mockFetch();
    const ok = global.fetch;
    global.fetch = (path, opts) => (path === "/api/real/obo/run" ? Promise.reject(new Error("offline")) : ok(path, opts));
    render(<RealObo />);
    await waitFor(() => expect(screen.getByTestId("real-obo-run")).toBeTruthy());
    fireEvent.click(screen.getByTestId("real-obo-run"));
    await waitFor(() => expect(screen.getByTestId("real-obo-error").textContent).toMatch(/offline/));
    expect(screen.getByTestId("real-obo-run").disabled).toBe(false);
    expect(screen.getByTestId("real-obo-run").textContent).toBe("Run live");
  });

  it("says a failed run 'finished with a failure', and 'stopped early' only when a step was skipped", async () => {
    const failedNoSkip = { ...RUN, ok: false, frames: RUN.frames.slice(0, 3).map((f, i) => (i === 2 ? { ...f, state: "refused" } : f)) };
    mockFetch({ run: failedNoSkip });
    render(<RealObo />);
    await waitFor(() => expect(screen.getByTestId("real-obo-run")).toBeTruthy());
    fireEvent.click(screen.getByTestId("real-obo-run"));
    await waitFor(() => expect(screen.getByTestId("real-obo-frames").textContent).toMatch(/finished with a failure/));
    cleanup();
    const skipped = { ...RUN, ok: false, frames: [...RUN.frames.slice(0, 2), { ...RUN.frames[2], state: "error" }, { ...RUN.frames[3], state: "skipped" }] };
    mockFetch({ run: skipped });
    render(<RealObo />);
    await waitFor(() => expect(screen.getByTestId("real-obo-run")).toBeTruthy());
    fireEvent.click(screen.getByTestId("real-obo-run"));
    await waitFor(() => expect(screen.getByTestId("real-obo-frames").textContent).toMatch(/stopped early/));
  });
});

describe("Real mode in the app", () => {
  it("keeps the Raw Real frames inspector on its retained tab and says it is live", async () => {
    mockFetch({ source: "real" });
    render(<App />);
    await screen.findByTestId("console-view");
    fireEvent.click(activeShell().getByTestId("nav-real"));
    await waitFor(() => expect(screen.getByTestId("real-obo")).toBeTruthy());
    expect(screen.queryByTestId("scenario-picker")).toBeNull();
    // No modal until /api/info has answered, then REAL (the mode is read from the server).
    await waitFor(() => expect(screen.getByTestId("mode-modal").getAttribute("data-mode")).toBe("real"));
    expect(screen.getByTestId("mode-modal").textContent).toMatch(/REAL/);
    expect(screen.getByTestId("mode-modal").textContent).toMatch(/live calls/i);
    expect(screen.getByTestId("mode-modal").textContent).toMatch(/secrets are never shown/);
    expect(screen.getByTestId("mode-modal").textContent).toMatch(/real sign-in as the person in this lab's \.env/);
    expect(screen.getByTestId("mode-modal").textContent).toMatch(/inferred from accepted or refused, not reported by the gateway/);
    expect(screen.queryByTestId("sim-banner")).toBeNull();
  });

  it("a Real lab never shows a MOCK modal while /api/info is pending or after it answers", async () => {
    mockFetch({ source: "real" });
    const ok = global.fetch;
    let release;
    const held = new Promise((r) => { release = r; });
    global.fetch = (path, opts) => (path === "/api/info" ? held.then(() => ok(path, opts)) : ok(path, opts));
    const seen = new Set();
    // Records keep the value an attribute had before a later change, so a MOCK dialog that is committed and flipped to REAL in the same act() is still seen.
    const watch = new MutationObserver((records) => {
      for (const r of records) if (r.type === "attributes" && r.attributeName === "data-mode" && r.oldValue) seen.add(r.oldValue);
      const m = document.querySelector('[data-testid="mode-modal"]');
      if (m) seen.add(m.getAttribute("data-mode"));
    });
    watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ["data-mode"] });
    render(<App />);
    await screen.findByText("Loading the lab…");
    expect(document.querySelector(".agent-lab-root")).toBeNull();
    expect(screen.queryByTestId("mode-modal")).toBeNull();
    release();
    await waitFor(() => expect(screen.getByTestId("mode-modal").getAttribute("data-mode")).toBe("real"));
    watch.disconnect();
    expect([...seen]).toEqual(["real"]);
  });

  it("Mock still shows the scenarios and the MOCK modal", async () => {
    mockFetch({ source: "mock" });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("scenario-picker")).toBeTruthy());
    expect(screen.queryByTestId("real-obo")).toBeNull();
    expect((await screen.findByTestId("mode-modal")).getAttribute("data-mode")).toBe("mock");
    expect(screen.getByTestId("mode-modal").textContent).toMatch(/fully simulated/i);
  });

  it("the REAL line never claims the run is simulated", async () => {
    mockFetch({ source: "real" });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("mode-modal").getAttribute("data-mode")).toBe("real"));
    expect(screen.getByTestId("mode-modal").textContent).not.toMatch(/fully simulated/i);
  });
});
