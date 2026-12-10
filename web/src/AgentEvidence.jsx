import React, { useEffect, useRef, useState } from "react";
import "./agent-run/agent-run.css";
import AgentColumn from "./agent-run/AgentColumn.jsx";
import AgentRunLayout from "./agent-run/AgentRunLayout.jsx";
import EvidenceColumn from "./agent-run/EvidenceColumn.jsx";
import useRevealedHops from "./agent-run/useRevealedHops.js";
import useChatResume from "./agent-run/useChatResume.js";
import { nowOf } from "./agent-run/nowLine.js";
import ConsoleViews from "./RealTokenSurface.jsx";
import RealTokensView, { MockWhatChanged } from "./RealTokensView.jsx";
import ShellBar from "./top-menu/ShellBar.jsx";
import Json from "./components/JsonPane.jsx";
import { governanceOf } from "./agent-run/governance.js";
import { matchPrompt, promptsFor } from "./promptRouter.js";
import { consoleDefaultGraph, consoleGraph } from "./consoleDiagram.js";


const LAB = "pf-privilege-obo";
const safeJson = async (response) => {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message || body.error || `The run could not start (HTTP ${response.status}).`);
  return body;
};
// The pinned Agent and Console classify an operational `error` as Refused or
// Ready. Adapt only those labels in this lab, including when Details is opened
// later; no run state or Evidence is changed.
function useNeutralProgress(enabled) {
  useEffect(() => {
    if (!enabled) return undefined;
    const text = "Run finished with an operational failure · not an authorization refusal";
    const observedDocuments = new Map();
    const watchWindow = (child) => {
      if (!child || child === document || observedDocuments.has(child)) return;
      const childObserver = new MutationObserver(fix);
      childObserver.observe(child, { childList: true, subtree: true });
      observedDocuments.set(child, childObserver);
    };
    const fix = () => {
      document.querySelectorAll(".agent-lab-root [data-testid='console-progress-status']").forEach((progress) => {
        if (progress.dataset.state === "error" && progress.textContent === text) return;
        progress.dataset.state = "error";
        progress.textContent = text;
      });
      for (const doc of new Set([document, ...observedDocuments.keys()].map((child) => child.querySelector?.(".agentcol")?.ownerDocument || child))) {
        doc.querySelectorAll(".agent-lab-root :is(.agentcol__head, .agentcol-fold, .agentcol-away) .ev-tag, .agentcol-window .agentcol__head .ev-tag").forEach((chip) => {
          if (chip.dataset.state === "bad" && chip.textContent === "Failed (operational error)") return;
          chip.dataset.state = "bad";
          chip.textContent = "Failed (operational error)";
        });
      }
      document.querySelectorAll(".agent-lab-root .agentcol-away > button").forEach((button) => {
        const name = button.getAttribute("aria-label")?.replace(/Refused|Ready|Done/, "Failed (operational error)");
        if (name && name !== button.getAttribute("aria-label")) button.setAttribute("aria-label", name);
      });
    };
    const observer = new MutationObserver(fix);
    document.querySelectorAll(".agent-lab-root").forEach((root) => observer.observe(root, { childList: true, subtree: true }));
    fix();
    observer.observe(document.body, { childList: true, subtree: true });
    // The portal's host moves out of this document, so discover the pop-out at
    // its creation rather than trying to find that host later. The pinned kit
    // uses the page's own window.open. Never look into another window's contents.
    const open = window.open;
    const openedOpen = (...args) => {
      const child = open.apply(window, args);
      try { watchWindow(child?.document); } catch { /* Cross-origin windows are not this lab's pop-out. */ }
      return child;
    };
    window.open = openedOpen;
    return () => {
      observer.disconnect();
      if (window.open === openedOpen) window.open = open;
      observedDocuments.forEach((childObserver) => childObserver.disconnect());
      observedDocuments.clear();
    };
  }, [enabled]);
}

const completedTurn = (turn, body, hops, selected) => {
  const failedFrame = body.frames?.find((frame) => frame.state === "error");
  const operationalFailure = selected.kind === "real" && !body.ok && Boolean(failedFrame);
  const status = operationalFailure ? failedFrame.response?.status : body.http;
  return {
  ...turn,
  working: false,
  // A completed Mock refusal is a result, not an interrupted chat. Keep it
  // rebuildable through the shared resume hook (Real is never replayed there).
  status: operationalFailure ? "error" : selected.kind === "real" ? (body.ok ? "done" : "refused") : "done",
  outcome: body.ok ? "PERMIT" : operationalFailure ? null : "DENY",
  text: operationalFailure
    ? `${selected.text} finished with an error${status ? `: HTTP ${status}` : ""}. The Evidence column shows the operational failure; this is not an authorization decision.`
    : `${selected.text} finished: ${body.ok ? "allowed" : "refused"}. The Evidence column shows the actual result${body.http ? ` (HTTP ${body.http})` : ""}.`,
  hops,
  steps: hops,
  ucId: turn.scenario || turn.shape,
  runId: body.id,
  governance: governanceOf(hops),
  };
};

export default function AgentEvidence({ catalog = { scenarios: [] }, source = "mock", onRan, onReset, onActivate, shellBar = {}, detailsFooter = null, hidden = false, children = null }) {
  const [turns, setTurns] = useState([]);
  const [current, setCurrent] = useState(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(null);
  const [generation, setGeneration] = useState(0);
  const [draft, setDraft] = useState("");
  const [consoleWidth, setConsoleWidth] = useState(1200);
  const [consoleLayout, setConsoleLayout] = useState(null);
  const [canvasGeneration, setCanvasGeneration] = useState(0);
  // Console and Details use different canvas mounts. Observe each mount rather
  // than whichever node a one-time effect found before opening Details.
  const watchConsoleWidth = (canvas) => {
    const width = canvas?.clientWidth || 1200;
    setConsoleWidth(width);
    setConsoleLayout(canvas ? `${width}px` : "hidden");
    setCanvasGeneration((value) => value + 1);
    if (!canvas || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const next = entry.contentRect.width;
      setConsoleWidth(next);
      setConsoleLayout(`${next}px`);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  };
  // The same logical run goes from a pending zero-hop state to its completed
  // evidence. Key that transition so the shared hook reveals the finished hops;
  // EvidenceColumn keeps current.id for its diagram-position persistence.
  const live = useRevealedHops({ hops: current?.hops || [], runKey: current ? `${current.id}-${current.run ? "complete" : "pending"}` : "empty", animate: false, holds: "terminal" });
  const prompts = promptsFor(catalog, source);
  const promptsRef = useRef(prompts);
  promptsRef.current = prompts;
  const submitRef = useRef(null);
  const activeRef = useRef(null);
  const runGeneration = useRef(0);
  const restoredRef = useRef(null);

  // The shared hook decides once, on its first known mode. App resolves /api/info
  // before /api/catalog, so wait for that catalog too or a restored Mock turn has
  // no route and never rebuilds its Evidence (Real is still never rebuilt).
  useChatResume({ labId: LAB, turns, setTurns, mode: source, modeKnown: Boolean(catalog), rebuild: (turn) => {
    if (turn.hops?.length) return;
    const prompt = promptsRef.current.find((p) => p.scenario?.id === turn.ucId || (turn.shape && p.shape === turn.ucId));
    if (prompt) {
      restoredRef.current = turn;
      queueMicrotask(() => submitRef.current?.(prompt, true));
    }
  } });

  const resetMounted = useRef(false);
  useEffect(() => {
    // The shared resume hook reads the saved conversation in a layout effect. Do not wipe that
    // restored text with this ordinary effect's first run; later mode changes and Start over do clear it.
    if (!resetMounted.current) { resetMounted.current = true; return; }
    setCurrent(null);
    setSelected(null);
    setTurns([]);
    setDraft("");
    restoredRef.current = null;
    activeRef.current = null;
    runGeneration.current += 1;
    setBusy(false);
  }, [source, generation]);

  const clear = () => {
    // Invalidate a waiting reply before clearing the view. App has already
    // announced pfo:reset for the shell; the shared Agent has cleared the chat.
    activeRef.current = null;
    runGeneration.current += 1;
    setBusy(false);
    setCurrent(null);
    setSelected(null);
    setTurns([]);
    setDraft("");
    setGeneration((v) => v + 1);
  };
  useEffect(() => {
    window.addEventListener("pfo:reset", clear);
    return () => window.removeEventListener("pfo:reset", clear);
  }, []);

  // A restored chat is text only: the shared hook rebuilds its last completed Mock turn once.
  // Starting it here (after the first effects, not during a render or a storage callback) lets that
  // rebuilt result become the Evidence run again; Real is never rebuilt by useChatResume.
  const onStartOver = async () => {
    // App supplies and owns its one server reset. In standalone use, retain the
    // component's previous self-contained reset behavior.
    clear();
    if (onReset) await onReset();
    else {
      await fetch("/api/reset", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => null);
      window.dispatchEvent(new CustomEvent("pfo:reset"));
    }
  };

  const run = async (prompt, rebuild = false) => {
    if (activeRef.current) return;
    const selectedRoute = matchPrompt(prompt.text, promptsRef.current);
    if (selectedRoute.kind === "unknown") return;
    // Picker/composer events can originate while Teaching + logs has hidden this
    // landing. Bring the completed result into view instead of running invisibly.
    // Restoring a completed Mock turn is the internal rebuild: never navigate for it.
    if (!rebuild) onActivate?.();
    const id = `${selectedRoute.kind}-${prompt.scenario?.id || prompt.shape}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const generationAtStart = runGeneration.current;
    const stale = () => activeRef.current !== id || runGeneration.current !== generationAtStart;
    const selectedPrompt = { ...selectedRoute, text: prompt.text };
    const turn = {
      id, you: prompt.text, working: true, steps: [], hops: [],
      scenario: prompt.scenario?.id, shape: prompt.shape, ucId: prompt.scenario?.id || prompt.shape,
    };
    activeRef.current = id;
    setBusy(true);
    if (rebuild) setTurns((ts) => ts.map((t) => t.id === restoredRef.current?.id ? turn : t));
    else setTurns((ts) => [...ts, turn]);
    setCurrent({ id, hops: [], prompt: selectedPrompt });
    window.dispatchEvent(new CustomEvent("pfo:run-start"));
    let ok = false;
    try {
      const path = selectedRoute.kind === "real" ? "/api/real/obo/run" : "/api/run";
      const body = selectedRoute.kind === "real" ? { shape: selectedRoute.shape, refusal: selectedRoute.refusal } : { scenario: selectedRoute.scenario.id };
      const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const result = await safeJson(response);
      if (stale()) return;
      const hops = result.evidenceHops || [];
      const done = completedTurn(turn, result, hops, selectedPrompt);
      setTurns((ts) => ts.map((t) => t.id === id ? done : t));
      setCurrent({ id, hops, prompt: selectedPrompt, run: result });
      onRan?.(result.id || null);
      ok = true;
    } catch (error) {
      if (stale()) return;
      const failed = { ...turn, working: false, status: "error", text: `The run could not start: ${error.message}` };
      setTurns((ts) => ts.map((t) => t.id === id ? failed : t));
      setCurrent(null);
      onRan?.(null);
    } finally {
      if (!stale()) {
        setBusy(false);
        activeRef.current = null;
        window.dispatchEvent(new CustomEvent("pfo:run-end", { detail: { ok } }));
      }
    }
  };
  submitRef.current = run;

  const say = (text) => {
    if (activeRef.current) return;
    setDraft("");
    const route = matchPrompt(text, prompts);
    if (route.kind === "unknown") {
      setTurns((ts) => [...ts, { id: `note-${Date.now()}`, you: text, status: "note", text: "Pick a scenario from All prompts. I run only the exact flows listed there; nothing was started." }]);
      return;
    }
    const prompt = route.kind === "mock"
      ? prompts.find((p) => p.scenario?.id === route.scenario.id)
      : prompts.find((p) => p.shape === route.shape);
    if (prompt) run(prompt);
  };

  const working = busy || live.playing;
  const operationalFailure = source === "real" && current?.run?.ok === false && current.run.frames?.some((frame) => frame.state === "error");
  // The pinned Agent has no operational-error chip. Do not call one "Refused" or
  // "Ready": its Now line and the neutral ERROR Evidence decision carry the result.
  const status = busy ? "running" : operationalFailure ? "error" : current?.run?.ok === false ? "refused" : current ? "done" : "ready";
  const decision = current?.run && live.done ? { outcome: current.run.ok ? "PERMIT" : operationalFailure ? "ERROR" : "DENY", text: current.prompt.text } : null;
  const now = nowOf(live);
  // An expected CONTROL refusal is completed evidence, not a stopped run. Keep
  // the shared status line for every other outcome without changing its kit.
  const failedNow = operationalFailure && live.done ? { ...now, state: "stopped", word: "Failed", text: "Run failed. This is an operational error, not an authorization refusal.", announce: "Failed: the run ended with an operational error, not an authorization refusal." } : null;
  const completedControl = source === "real" && current?.run?.ok && live.done;
  const agentNow = failedNow || (completedControl && current?.run?.frames?.some((frame) => frame.id === "refused" && frame.state === "refused") ? { ...now, state: "done", word: "Done", text: "Run completed, including its deliberate CONTROL refusal." } : now);
  // The kit groups an `error` hop with a denial in its screen-reader progress
  // helper. Remove only that incorrect label; the failed hop remains fully visible.
  useNeutralProgress(operationalFailure && live.done);
  const agent = (
    <AgentColumn
      agent={{ initials: "PF", name: "On-behalf-of agent", actingFor: "the person in the selected PingFederate flow" }}
      status={operationalFailure ? "refused" : status}
      now={agentNow}
      turns={turns.map((t) => t.working && t.id === current?.id ? { ...t, steps: live.shown, hops: current?.hops || [] } : t)}
      live={live}
      starter={{ title: "Choose an OBO flow", blurb: "Every flow is deterministic. Pick All prompts to run one, or copy its exact label into the composer. Real choices include their deliberate refused control." }}
      picker={{ label: "All prompts", groups: [{ label: "Flow (run)", items: prompts.map((p) => ({ id: p.id, text: p.text, title: p.scenario ? `Tool: ${p.scenario.tool}; expected result: ${p.scenario.expect}` : "Runs the flow and its refused control", testId: `prompt-${p.id}`, onPick: () => run(p) })) }] }}
      composer={{ kind: "chat", value: draft, onChange: setDraft, onSubmit: () => say(draft), running: working, maxLength: 240, placeholder: "Ask for an OBO flow from All prompts…", history: turns.map((t) => t.you) }}
    />
  );
  const consoleNav = shellBar.nav ? (id) => {
    // Story starts from Details and exits to the Console tab. Its shell's Console
    // link must also leave Details, without remounting or replaying the run.
    shellBar.nav.onSelect?.(id);
    if (id === "agent" && !hidden) document.querySelector(".agent-lab-root > div:not([hidden]) [data-testid='extra-view-switch']")?.click();
  } : undefined;
  const consoleShellBar = { ...shellBar, nav: shellBar.nav ? { ...shellBar.nav, onSelect: consoleNav } : shellBar.nav };
  const labPages = children ? <div className="agent-lab-pages" hidden={!hidden}><ShellBar {...consoleShellBar} />
    <div className="accent-rule" aria-hidden="true" />
    {children}
  </div> : null;
  const evidence = (
    <EvidenceColumn
      labId={LAB}
      hops={current?.hops || []}
      shown={live.shown}
      selected={selected}
      onSelect={setSelected}
      onCloseDetail={() => setSelected(null)}
      decision={decision}
      started={Boolean(current?.hops.length)}
      working={working}
      runKey={current?.id}
      onReplay={live.replay}
      JsonView={Json}
      active={!hidden}
      viewContent={{ tokens: source === "real" ? <RealTokensView shown={live.shown} /> : <MockWhatChanged hops={live.shown} /> }}
      lead={source === "real" ? <p className="hint">Subject, exchanged access and actor token values and decodes stay server-side. The server compares only selected original claim values with backend-reported claims. Sequence, Movie reel, Topology and Flow distinguish observed replies from inferred gateway exchange and dispatch hops.</p> : undefined}
      onSkip={live.skip}
      saveTurns={turns.filter((t) => t.runId === current?.run?.id)}
      real={source === "real"}
      noViewText={source === "real" ? "Choose Tokens for the gateway's backend-observed claims and the server-computed comparison, or Raw Real frames for the individual calls with all original credentials hidden." : undefined}
      // The legacy studio graph has different nodes from this run. The shared kit draws only observed hops instead.
      starterCast={source === "real" ? ["browser", "bff", "idp", "privilege", "mcp"] : ["browser", "bff", "idp", "gateway", "privilege", "mcp"]}
    >
        {/* Passwords, client secrets and made-up control credentials never enter Evidence. */}
    </EvidenceColumn>
  );
  // ConsoleViews sends a filled preset through the mounted Agent composer.
  const consolePrompts = prompts.map((prompt) => ({ id: prompt.id, text: prompt.text }));
  // A pending run has no evidence, so it gets no supplied default graph. Its
  // completed evidence replaces that empty canvas on this mount's run key;
  // keeping the default graph mounted here would retain its 465px coordinates.
  const diagramGraph = current ? (current.hops.length ? consoleGraph(current.hops, consoleWidth) : null)
    : consoleDefaultGraph(source === "real");
  return <div className="agent-lab-root"><div hidden={hidden}><ConsoleViews
    labId={LAB}
    graph={diagramGraph}
    prompts={consolePrompts}
    usedPrompts={turns.map((turn) => turn.you)}
    busy={working}
    onFill={setDraft}
    shellBar={consoleShellBar}
    agent={agent}
    run={{ hops: current?.hops || [], shown: live.shown, live, selected, onSelect: setSelected, onClose: () => setSelected(null), JsonView: Json, mode: source, runKey: `${canvasGeneration}-${consoleLayout ?? "measuring"}` }}
    onConsoleWidth={watchConsoleWidth}
    intro={{
      title: "On-behalf-of Agent Console",
      summary: "Choose an OBO flow. The agent performs its real or simulated token exchange and records the evidence from that one run.",
      steps: [
        { label: "You ask", text: "Pick a preset to fill Chat and send it, or copy an exact prompt and press Send." },
        { label: "The agent exchanges", text: "PingFederate issues the subject token; Two Tokens separately issues the agent actor token." },
        { label: "The gateway checks", text: "The gateway accepts or refuses the request before the backend is called." },
        { label: "You inspect the run", text: "Activity and Active Tokens show this run. Show details opens every Evidence view." },
      ],
      apis: [
        { term: "Token exchange", description: "RFC 8693 turns the person's ID token into the subject access token, with no actor in this exchange.", example: "POST <your PingFederate issuer>/as/token.oauth2" },
        { term: "Two Tokens", description: "Authorization carries the subject access token; X-Actor-Token carries the separate client-credentials actor token.", example: "POST <your Privilege gateway>/mcp" },
      ],
    }}
    onStartOver={onStartOver}
    evidence={evidence}
    details={(slot) => <main id="agent-evidence-main" aria-label="Agent and Evidence">{slot}{detailsFooter}</main>}
  /></div>{labPages}</div>;
}
