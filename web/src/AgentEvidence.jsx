import React, { useEffect, useRef, useState } from "react";
import "./agent-run/agent-run.css";
import AgentColumn from "./agent-run/AgentColumn.jsx";
import AgentRunLayout from "./agent-run/AgentRunLayout.jsx";
import EvidenceColumn from "./agent-run/EvidenceColumn.jsx";
import useRevealedHops from "./agent-run/useRevealedHops.js";
import useChatResume from "./agent-run/useChatResume.js";
import { nowOf } from "./agent-run/nowLine.js";
import RealTokensView from "./RealTokensView.jsx";
import Json from "./components/JsonPane.jsx";
import { governanceOf } from "./agent-run/governance.js";
import { matchPrompt, promptsFor } from "./promptRouter.js";


const LAB = "pf-privilege-obo";
const safeJson = async (response) => {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message || body.error || `The run could not start (HTTP ${response.status}).`);
  return body;
};
const completedTurn = (turn, body, hops, selected) => ({
  ...turn,
  working: false,
  // A completed Mock refusal is a result, not an interrupted chat. Keep it
  // rebuildable through the shared resume hook (Real is never replayed there).
  status: selected.kind === "real" ? (body.ok ? "done" : "refused") : "done",
  outcome: body.ok ? "PERMIT" : "DENY",
  text: `${selected.text} finished: ${body.ok ? "allowed" : "refused"}. The Evidence column shows the actual result${body.http ? ` (HTTP ${body.http})` : ""}.`,
  hops,
  steps: hops,
  ucId: turn.scenario || turn.shape,
  runId: body.id,
  governance: governanceOf(hops),
});

export default function AgentEvidence({ catalog, source = "mock", onRan, onReset, onActivate }) {
  const [turns, setTurns] = useState([]);
  const [current, setCurrent] = useState(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(null);
  const [generation, setGeneration] = useState(0);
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

  useChatResume({ labId: LAB, turns, setTurns, mode: source, modeKnown: true, rebuild: (turn) => {
    if (turn.hops?.length) return;
    const prompt = promptsRef.current.find((p) => p.scenario?.id === turn.ucId || p.shape === turn.ucId);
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
    const route = matchPrompt(text, prompts);
    if (route.kind === "unknown") {
      setTurns((ts) => [...ts, { id: `note-${Date.now()}`, you: text, status: "note", text: "Pick a scenario from All prompts. I run only the exact flows listed there; nothing was started." }]);
      return;
    }
    const prompt = prompts.find((p) => p.scenario?.id === route.scenario?.id || p.shape === route.shape);
    if (prompt) run(prompt);
  };

  const working = busy || live.playing;
  const status = busy ? "running" : current?.run?.ok === false ? "refused" : current ? "done" : "ready";
  const decision = current?.run && live.done ? { outcome: current.run.ok ? "PERMIT" : "DENY", text: current.prompt.text } : null;
  const now = nowOf(live);
  // An expected CONTROL refusal is completed evidence, not a stopped run. Keep
  // the shared status line for every other outcome without changing its kit.
  const completedControl = source === "real" && current?.run?.ok && live.done;
  const agentNow = completedControl ? { ...now, state: "done", word: "Done", text: current.run.frames?.some((frame) => frame.id === "refused" && frame.state === "refused") ? "Run completed, including its deliberate CONTROL refusal." : "Run completed." } : now;
  const agent = (
    <AgentColumn
      agent={{ initials: "PF", name: "On-behalf-of agent", actingFor: "the person in the selected PingFederate flow" }}
      status={status}
      now={agentNow}
      turns={turns.map((t) => t.working && t.id === current?.id ? { ...t, steps: live.shown, hops: current?.hops || [] } : t)}
      live={live}
      starter={{ title: "Choose an OBO flow", blurb: "Every flow is deterministic. Pick All prompts to run one, or copy its exact label into the composer. Real choices include their deliberate refused control." }}
      picker={{ label: "All prompts", groups: [{ label: "Flow (run)", items: prompts.map((p) => ({ id: p.id, text: p.text, title: p.scenario ? `Tool: ${p.scenario.tool}; expected result: ${p.scenario.expect}` : "Runs the flow and its refused control", testId: `prompt-${p.id}`, onPick: () => run(p) })) }] }}
      composer={{ kind: "chat", onSubmit: say, running: working, maxLength: 240, placeholder: "Ask for an OBO flow from All prompts…", history: turns.map((t) => t.you) }}
    />
  );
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
      viewContent={source === "real" && live.shown.length ? { tokens: <RealTokensView shown={live.shown} /> } : {}}
      lead={source === "real" ? <p className="hint">Real original subject and actor tokens stay server-side. Sequence, Movie reel, Topology and Flow distinguish observed replies from inferred gateway exchange and dispatch hops.</p> : undefined}
      onSkip={live.skip}
      saveTurns={turns.filter((t) => t.runId === current?.run?.id)}
      real={source === "real"}
      noViewText={source === "real" ? "The selected gateway New-token Evidence view is not on an independent Raw Real tab. Choose Tokens above for backend whoami claims, or Raw Real for the individual frames." : undefined}
      // The legacy studio graph has different nodes from this run. The shared kit draws only observed hops instead.
      starterCast={source === "real" ? ["browser", "bff", "idp", "privilege", "mcp"] : ["browser", "bff", "idp", "gateway", "privilege", "mcp"]}
    >
        {/* Raw Real frames and the Tokens view show only backend whoami claims. */}
    </EvidenceColumn>
  );
  return <AgentRunLayout labId={LAB} agent={agent} evidence={evidence} onStartOver={onStartOver} />;
}
