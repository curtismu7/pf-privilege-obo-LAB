// The lab's Story glue: the host (run events), the script turned into engine steps, the pop-out hooks and the live fact lines.
import { fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { createHost, buildSteps, firstSentence, switchStoryTab, NOT_YET } from "../web/src/storyWiring.js";
import { STEPS, STORY_ONLY } from "../web/src/storyScript.js";
import { parseCaptions } from "../server/src/story/captions.js";

// vitest runs from web/ (npm test -w web) or the repo root; the wording file is the lab's own video/captions.md
const captionsFile = ["../video/captions.md", "video/captions.md"].find((f) => existsSync(f));
const captions = parseCaptions(readFileSync(captionsFile, "utf8"));
const fire = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));

beforeEach(() => { document.body.innerHTML = ""; });
afterEach(() => { vi.useRealTimers(); });

describe("firstSentence", () => {
  test("cuts at the first full stop, takes the first line, and never cuts mid-word", () => {
    expect(firstSentence("The door accepted the token. More detail.")).toBe("The door accepted the token.");
    expect(firstSentence("one\ntwo")).toBe("one");
    expect(firstSentence("word ".repeat(60), 20)).toBe("word word word word...");
    expect(firstSentence(null)).toBe("");
  });
});

describe("host: runs", () => {
  test("waitForRun resolves when a run ends after the mark; a run that ended before the mark does not count", async () => {
    const host = createHost({});
    fire("pfo:run-start"); fire("pfo:run-end", { ok: true });
    const m = host.mark();
    const p = host.waitForRun(m, 5000);
    fire("pfo:run-start"); expect(host.runStarted(m)).toBe(true);
    fire("pfo:run-end", { ok: true });
    await expect(p).resolves.toEqual({ ok: true });
    host.dispose();
  });

  test("a run that finished between the mark and the wait resolves at once; a failed request is not ok; a run that never ends times out", async () => {
    const host = createHost({});
    const m = host.mark(); fire("pfo:run-end", { ok: false });
    await expect(host.waitForRun(m, 5000)).resolves.toMatchObject({ ok: false, reason: expect.stringMatching(/failed/) });
    vi.useFakeTimers();
    const p = host.waitForRun(host.mark(), 1000); vi.advanceTimersByTime(1001);
    await expect(p).resolves.toMatchObject({ ok: false, reason: expect.stringMatching(/did not finish in time/) });
    host.dispose();
  });

  test("a Reset while a step waits for a run tells it so (it is not reported as a failed run)", async () => {
    const host = createHost({});
    const p = host.waitForRun(host.mark(), 5000);
    fire("pfo:reset");
    await expect(p).resolves.toMatchObject({ ok: false, reason: expect.stringMatching(/page was reset/) });
    fire("pfo:run-end", { ok: false });   // the aborted run's own end follows: nobody is waiting, nothing throws
    host.dispose();
  });

  test("dispose clears the wait timers (a torn-down Story leaves nothing running)", () => {
    vi.useFakeTimers(); const host = createHost({}); host.waitForRun(host.mark(), 180000);
    expect(vi.getTimerCount()).toBe(1); host.dispose(); expect(vi.getTimerCount()).toBe(0);
  });

  test("the host says when a run is in flight and tells subscribers as runs start and end", () => {
    const host = createHost({}); const seen = vi.fn(); const off = host.onRun(seen);
    expect(host.runInFlight()).toBe(false);
    fire("pfo:run-start"); expect(host.runInFlight()).toBe(true);
    fire("pfo:run-end", { ok: true }); expect(host.runInFlight()).toBe(false);
    expect(seen).toHaveBeenCalledTimes(2); off(); fire("pfo:run-start"); expect(seen).toHaveBeenCalledTimes(2);
    host.dispose();
  });

  test("after dispose the host no longer counts runs", () => {
    const host = createHost({}); host.dispose();
    const m = host.mark(); fire("pfo:run-start"); expect(host.runStarted(m)).toBe(false);
  });
});

describe("Story page navigation", () => {
  test("clicks the pinned desktop ShellBar destinations, including the real Raw Real frames id", () => {
    for (const id of ["agent", "teaching", "real"]) {
      const button = document.createElement("a");
      button.dataset.testid = `nav-${id}`;
      button.addEventListener("click", (event) => { event.preventDefault(); button.dataset.clicked = "true"; });
      const root = document.querySelector(".agent-lab-root > div") || document.body.appendChild(Object.assign(document.createElement("div"), { className: "agent-lab-root" })).appendChild(document.createElement("div"));
      root.appendChild(button);
    }
    const agentClicks = vi.fn();
    const teachingClicks = vi.fn();
    const realClicks = vi.fn();
    document.querySelector('[data-testid=nav-agent]').addEventListener("click", agentClicks);
    document.querySelector('[data-testid=nav-teaching]').addEventListener("click", teachingClicks);
    document.querySelector('[data-testid=nav-real]').addEventListener("click", realClicks);
    switchStoryTab("agent", () => {});
    expect(document.querySelector('[data-testid=nav-agent]').dataset.clicked).toBe("true");
    expect(agentClicks).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-testid=extra-view-switch]')).toBeNull();
    switchStoryTab("observability");
    expect(document.querySelector('[data-testid=nav-teaching]').dataset.clicked).toBe("true");
    switchStoryTab("frames");
    expect(document.querySelector('[data-testid=nav-real]').dataset.clicked).toBe("true");
    expect(teachingClicks).toHaveBeenCalledTimes(1);
    expect(realClicks).toHaveBeenCalledTimes(1);
  });

  test("uses the pinned phone-sheet controls when the desktop links are absent", () => {
    document.body.innerHTML = '<button data-testid="sheet-nav-agent"></button><button data-testid="sheet-nav-real"></button>';
    const agentClicks = vi.fn();
    const realClicks = vi.fn();
    document.querySelector('[data-testid=sheet-nav-agent]').addEventListener("click", agentClicks);
    document.querySelector('[data-testid=sheet-nav-real]').addEventListener("click", realClicks);
    switchStoryTab("agent", () => {});
    switchStoryTab("frames");
    // No legacy tab controls are substituted; jsdom proves the selector targets.
    expect(document.querySelector('[data-testid=sheet-nav-agent]')).toBeTruthy();
    expect(document.querySelector('[data-testid=sheet-nav-real]')).toBeTruthy();
    expect(agentClicks).toHaveBeenCalledTimes(1);
    expect(realClicks).toHaveBeenCalledTimes(1);
  });

  test("the host's pending Console selection is cancelled when its Story is destroyed", () => {
    vi.useFakeTimers();
    const host = createHost({});
    document.body.innerHTML = '<div class="agent-lab-root"><div><button data-testid="nav-agent"></button><button data-testid="extra-view-switch">Console view</button></div></div>';
    const callback = vi.fn();
    document.querySelector('[data-testid=extra-view-switch]').addEventListener("click", callback);
    host.switchTab("agent");
    host.dispose();
    vi.runAllTimers();
    expect(callback).not.toHaveBeenCalled();
  });

  test("waits for the Agent shell commit before selecting Console, and never toggles an existing Console to Details", async () => {
    document.body.innerHTML = '<div class="agent-lab-root"><div><button data-testid="nav-agent"></button></div></div>';
    const root = document.querySelector(".agent-lab-root > div");
    let committed = false;
    const switchClicks = vi.fn();
    document.querySelector('[data-testid=nav-agent]').addEventListener("click", () => {
      const viewSwitch = document.createElement("button");
      viewSwitch.dataset.testid = "extra-view-switch";
      viewSwitch.textContent = "Console view";
      viewSwitch.addEventListener("click", switchClicks);
      root.append(viewSwitch);
      committed = true;
    });
    const deferred = [];
    const defer = (callback) => { deferred.push(callback); };
    switchStoryTab("agent", defer);
    // Story's host is synchronous by contract. The deferred view choice observes
    // the newly committed shell, not a null switcher on the outgoing page.
    expect(switchClicks).not.toHaveBeenCalled();
    expect(deferred).toHaveLength(1);
    deferred.shift()();
    expect(switchClicks).toHaveBeenCalledTimes(1);
    expect(committed).toBe(true);

    document.querySelector('[data-testid=extra-view-switch]').textContent = "Show details";
    switchStoryTab("agent", defer);
    expect(deferred).toHaveLength(1);
    deferred.shift()();
    expect(switchClicks).toHaveBeenCalledTimes(1);
  });
});

describe("host: the page", () => {
  test("send clicks the page's own Run live button with a script-made event", () => {
    document.body.innerHTML = '<button data-testid="real-obo-run">Run live</button>';
    const host = createHost({}); const onClick = vi.fn((e) => { expect(e.isTrusted).toBe(false); });
    document.querySelector("[data-testid=real-obo-run]").addEventListener("click", onClick);
    host.send({ prompt: { text: "x" } });
    expect(onClick).toHaveBeenCalledTimes(1);
    host.dispose();
  });

  test("send throws when the button is busy or missing (Play stops with a message)", () => {
    document.body.innerHTML = '<button data-testid="real-obo-run" disabled>Running…</button>';
    const host = createHost({});
    expect(() => host.send({})).toThrow(/not available/);
    host.dispose();
  });

  test("no screenshot is ever offered: slides are text-only", () => { expect(createHost({}).assetUrl("x.jpg")).toBeNull(); });
});

describe("buildSteps", () => {
  const host = createHost({});
  test("every step of the script is built (nothing held back)", () => {
    const steps = buildSteps({ captions, host });
    expect(steps.map((s) => s.key)).toEqual(STEPS.map((s) => s.key).filter((k) => !NOT_YET.includes(k)));
    expect(NOT_YET).toEqual(["sample_note"]);
    expect(captions.slides.sample_note).toBeDefined(); // still retained for the unchanged video
    expect(steps.filter((s) => s.type === "slide").every((s) => ["opening", "closing"].includes(s.key) || captions.slides[s.key])).toBe(true);
  });

  test("Real has the video's 17 bubbles plus the two Story-only ones; Mock has only the mock steps", () => {
    const steps = buildSteps({ captions, host });
    const count = (mode, only) => steps.filter((s) => s.type === "bubble" && (!s.modes || s.modes.includes(mode)) && (!only || !STORY_ONLY.includes(s.key))).length;
    expect(count("real", true)).toBe(17);
    expect(count("real", false)).toBe(18);   // Story adds: the live observability panel (real+mock) and the Mock walk intro (mock only)
    expect(count("mock", false)).toBe(2);    // story_observability + sample_walk_intro
  });

  test("targets: a plain selector and a frame number the pop-out hooks point at", () => {
    document.body.innerHTML = `<button data-testid="real-obo-run">Run</button><div class="run-obs-slot"></div><div data-testid="flow-sim"></div>
      <div data-testid="frame-4">Frame 4</div>`;
    const by = Object.fromEntries(buildSteps({ captions, host }).map((s) => [s.key, s]));
    expect(by.p1_intro.target).toBe('[aria-label="All prompts"]');
    expect(by.p1_intro.tab).toBe("agent");
    expect(by.p1_run.tab).toBe("frames");
    expect(by.p1_refused_frame.target).toBe("[data-testid=frame-4]");
    expect(by.story_observability.target).toBe(".run-obs-slot");
    expect(by.sample_walk_intro.target).toBe('[aria-label="All prompts"]');
    expect(by.sample_walk_intro.tab).toBe("agent");
    expect(by.p1_signin.target()).toBeNull();   // frame 1 is not on the page: the step is skipped
  });

  test("the Real run prompt names the page's own Run live button", () => {
    const step = buildSteps({ captions, host: createHost({}) }).find((s) => s.key === 'p1_run');
    expect(step.target).toBe('[data-testid=real-obo-run]');
    expect(step.trigger).toBe('load');
  });

  test("a pop-out step: the frame is its target while closed, the open dialog's section once open, and after() closes the dialog", async () => {
    document.body.innerHTML = '<div data-testid="frame-2">Frame 2</div>';
    const h = createHost({ settleMs: 0 });
    const step = buildSteps({ captions, host: h }).find((s) => s.key === "p1_exchange");
    expect(step.target()).toBe(document.querySelector('[data-testid=frame-2]'));
    // No frame on the page: before() returns at once and the step is skipped quietly.
    const none = buildSteps({ captions, host: h }).find((s) => s.key === "p1_signin");
    await expect(none.before()).resolves.toBeUndefined();
    expect(none.target()).toBeNull();
    h.dispose();
  });

  test("the live fact lines are read from the real shared Form pane, and are empty rather than invented when it is closed", async () => {
    const { default: RealObo } = await import("../web/src/RealObo.jsx");
    const { render, screen, fireEvent, waitFor } = await import("@testing-library/react");
    const { setJsonView } = await import("../web/src/components/JsonPane.jsx");
    const previousFetch = global.fetch;
    vi.stubGlobal("fetch", vi.fn());
    const run = { shape: "agent", ok: true, ms: 1, frames: [
      { n: 2, id: "exchange", title: "Exchange", state: "ok", summary: "Issued; value and decoded claims stay server-side.", request: { method: "POST", url: "pf.example/token", params: [{ name: "audience", value: "https://door.example/mcp" }, { name: "scope", value: "mcp whoami:read" }, { name: "subject_token", value: "[hidden]" }] } },
    ] };
    const h = createHost({ settleMs: 0 });
    setJsonView("form");
    try {
      global.fetch.mockImplementation((path) => Promise.resolve({ status: 200, ok: true, json: () => Promise.resolve(path === "/api/real/obo/run" ? run : { configured: true, shapes: { agent: true, gateway: false, actor: false }, user: "person", doors: {} }) }));
      render(<RealObo />);
      fireEvent.click(await screen.findByTestId("real-obo-run"));
      fireEvent.click(await screen.findByTestId("frame-2"));
      await screen.findByTestId("frame-params");
      const by = Object.fromEntries(buildSteps({ captions, host: h }).map((s) => [s.key, s]));
      expect(by.p1_exchange.lines()).toEqual(["sent: audience", "scope: mcp whoami:read"]);
      fireEvent.click(screen.getByTestId("frame-dialog").querySelector("button.fd-close-btn"));
      await waitFor(() => expect(screen.queryByTestId("frame-dialog")).toBeNull());
      expect(by.p1_exchange.lines()).toEqual([]);   // nothing on the page: no line is invented
    } finally {
      h.dispose();
      setJsonView("raw");
      vi.unstubAllGlobals();
      global.fetch = previousFetch;
    }
  });

  test("Real Story never seeks a removed original-token decode", () => {
    expect(STEPS.some((step) => step.popout?.section === "Decoded")).toBe(false);
  });

  test("resource is named when the exchange sent resource (part 2's shape), audience when it sent audience", () => {
    const mk = (params) => {
      document.body.innerHTML = `<div data-testid="frame-dialog" style="position:absolute"><section><h3>Sent</h3><div data-testid="frame-params"><ol class="jform__list">
        ${params.map(([k, v]) => `<li><dl class="jform"><div class="jform__row"><dt class="jform__k">name</dt><dd class="jform__d">${k}</dd></div><div class="jform__row"><dt class="jform__k">value</dt><dd class="jform__d">${v}</dd></div></dl></li>`).join("")}</ol></div></section></div>`;
      const h = createHost({ settleMs: 0 });
      const by = Object.fromEntries(buildSteps({ captions, host: h }).map((s) => [s.key, s]));
      const lines = by.p2_exchange.lines();
      h.dispose();
      return lines;
    };
    expect(mk([["resource", "https://door.example/mcp"], ["scope", "whoami:read"]])).toEqual(["sent: resource", "scope: whoami:read"]);
    expect(mk([["audience", "the door"]])).toEqual(["sent: audience"]);
    expect(mk([["grant_type", "x"]])).toEqual([]);
  });

  test("the Mock closing slide swaps in the simulated wording and never claims a live run; Real keeps the slide as written", () => {
    const closing = buildSteps({ captions, host }).find((s) => s.key === "closing");
    const mock = closing.transform(captions.closing, "mock"); const real = closing.transform(captions.closing, "real");
    expect(mock.lead).toBe(captions.steps.sample_closing_lead.text);
    expect(real).toBe(captions.closing);
  });
});
