import React, { useEffect, useRef, useState } from "react";
import ReactFlow, { applyNodeChanges, BaseEdge, Background, Controls, getBezierPath, MarkerType, Position } from "reactflow";
import "reactflow/dist/style.css";
import { postJson } from "./api.js";
import { getDiagram, getActorDiagram } from "./diagram-data.js";
import Json from "./components/JsonPane.jsx";
import GatewayTrace from "./gateway-trace/GatewayTrace";

// Studio diagram data (rule 17): nodes/edges come from data/diagram.json
// (diagram-studio/1 schema) - never hand-built here.
const studio = getDiagram();
const actorStudio = getActorDiagram();

// Map studio groups to lane accents.
const GROUP_COLOR = {
  user: "var(--lane-browser, #2a78d6)",
  gw: "var(--lane-mcp, #1baf7a)",
  p1: "var(--lane-idp, #eda100)",
  pf: "var(--lane-agent, #eb6834)",
  backend: "var(--lane-mcp, #1baf7a)",
  privilege: "var(--lane-privilege, #13805a)",
  tools: "var(--lane-mcp, #1baf7a)"
};

function StudioEdgeLabel({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, ...props }) {
  const { compact } = data;
  const [path, x, y] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  if (![x, y].every(Number.isFinite)) return null;
  const lines = String(data.shortLabel).split("\n");
  const lineHeight = 18;
  const maxChars = Math.max(...lines.map((line) => line.length));
  const boxWidth = maxChars * (compact ? 7.1 : 7.4) + 18;
  const boxHeight = lines.length * lineHeight + 8;
  return (
    <>
      <BaseEdge {...props} path={path} />
      <foreignObject x={x - boxWidth / 2} y={y - boxHeight / 2 - 45} width={boxWidth} height={boxHeight} className="actor-edge-label">
        <div xmlns="http://www.w3.org/1999/xhtml" className={`actor-edge-label-text${compact ? " compact" : ""}`}>
          {lines.map((line) => <span key={line}>{line}</span>)}
        </div>
      </foreignObject>
    </>
  );
}

function studioNodes(diagram = studio, compact = false) {
  return diagram.nodes.map((n) => ({
    id: n.id,
    position: compact && diagram.mobile?.[n.id] ? diagram.mobile[n.id] : { x: n.x ?? 0, y: n.y ?? 0 },
    data: {
      label: [n.label, ...(n.sub || [])].join("\n"),
      lane: n.group
    },
    sourcePosition: diagram === actorStudio ? (compact ? Position.Bottom : Position.Right) : undefined,
    targetPosition: diagram === actorStudio ? (compact ? Position.Top : Position.Left) : undefined,
    style: {
      width: diagram === actorStudio ? (compact ? 260 : 214) : 200,
      borderTop: `3px solid ${GROUP_COLOR[n.group] || "var(--control-border, #888)"}`
    }
  }));
}

function studioEdges(diagram = studio, compact = false) {
  return (diagram.edges || []).map((e, i) => ({
    id: e.id || `se${i}`,
    source: e.source,
    target: e.target,
    ariaLabel: e.label || undefined,
    label: diagram === actorStudio ? undefined : e.label || undefined,
    data: { shortLabel: e.shortLabel, compact },
    type: diagram === actorStudio ? "actor" : undefined,
    animated: true
  }));
}

function useActorWidth() {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const update = () => setWidth(window.innerWidth);
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return width;
}

const isActorScenario = (scenario) => scenario?.id === "actor-group" || scenario?.group === "Two tokens (actor)";

export default function FlowSim({ catalog, activeScenario, onActorOutcome, onScenarioDone, speed }) {
  const actorFlow = isActorScenario(activeScenario);
  const width = useActorWidth();
  const compact = actorFlow && width < 600;
  const diagram = actorFlow ? actorStudio : studio;
  const [nodes, setNodes] = useState(() => studioNodes());
  const [edges, setEdges] = useState(() => studioEdges());
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const runGeneration = useRef(0);
  const [walkIndex, setWalkIndex] = useState(-1);
  const [tool, setTool] = useState("SearchIndexTool");
  const [actorOutcome, setActorOutcome] = useState("actor-two-tokens");
  const actorOptions = (catalog?.scenarios || []).filter((s) => s.group === "Two tokens (actor)");
  const chosenActor = actorOptions.find((s) => s.id === actorOutcome);

  useEffect(() => {
    if (!activeScenario || activeScenario.id === "actor-group") return;
    run(activeScenario);
  }, [activeScenario]);

  useEffect(() => {
    if (activeScenario?.actorOutcome) setActorOutcome(activeScenario.actorOutcome);
  }, [activeScenario?.actorOutcome]);

  useEffect(() => {
    setNodes(studioNodes(diagram, compact));
    setEdges(studioEdges(diagram, compact));
    setResult(null);
    setWalkIndex(-1);
  }, [actorFlow, compact]);

  useEffect(() => {
    if (actorFlow && chosenActor?.tool) setTool(chosenActor.tool);
    else if (!actorFlow && tool === "whoami") setTool("SearchIndexTool");
  }, [chosenActor?.tool, actorFlow]);

  const reset = () => {
    runGeneration.current += 1;
    setRunning(false);
    setNodes(studioNodes(diagram, compact).map((n) => ({ ...n, position: { ...n.position } })));
    setEdges(studioEdges(diagram, compact).map((e) => ({ ...e, animated: true, style: undefined, labelStyle: undefined, markerEnd: undefined })));
    setResult(null);
    setWalkIndex(-1);
  };
  useEffect(() => {
    window.addEventListener("pfo:reset", reset);
    return () => window.removeEventListener("pfo:reset", reset);
  });

  const colorEdge = (index, ok) => {
    setEdges((prev) =>
      prev.map((e, i) =>
        i === index
          ? {
              ...e,
              animated: false,
              style: { stroke: ok ? "var(--accent, #b3261e)" : "#d02020", strokeWidth: 3 },
              markerEnd: { type: MarkerType.ArrowClosed, color: ok ? "var(--accent, #b3261e)" : "#d02020" }
            }
          : e
      )
    );
  };

  const run = async (scenario) => {
    reset();
    const generationAtStart = runGeneration.current;
    const stale = () => runGeneration.current !== generationAtStart;
    setRunning(true);
    setResult(null);
    setEdges((prev) => prev.map((e) => ({ ...e, animated: true })));
    // The page announces runs so the Story bar can say whose turn it is (a Mock replay of a recorded shape is still a run).
    window.dispatchEvent(new CustomEvent("pfo:run-start"));
    // Walk the SSO -> exchange -> run chain with the chosen scenario.
    const delay = (ms) => new Promise((r) => setTimeout(r, ms / (speed || 1)));
    const actor = isActorScenario(scenario);
    if (scenario.id === "actor-group") scenario = catalog?.scenarios?.find((s) => s.id === actorOutcome);
    if (!scenario) {
      setRunning(false);
      window.dispatchEvent(new CustomEvent("pfo:run-end", { detail: { ok: false } }));
      return;
    }
    if (!actor) {
      await delay(500);
      if (stale()) return;
      colorEdge(0, true); // SSO
      await delay(500);
      if (stale()) return;
    }
    // The user comes from the vertical cast (server-side fill uses the pack default).
    const ex = await postJson("/api/exchange", { user: catalog && catalog.cast ? catalog.cast.castUser : "priya.nair" });
    if (stale()) return;
    if (!actor) colorEdge(1, ex.status === 200);
    await delay(500);
    if (stale()) return;

    // The scenario's own tool wins; the picker is the fallback for custom runs.
    const effectiveTool = scenario.tool || tool;
    if (!actor && scenario.tool && scenario.tool !== tool) setTool(scenario.tool);
    const runRes = await postJson("/api/run", {
      scenario: scenario.id,
      subjectToken: ex.body && ex.body.token,
      tool: effectiveTool
    }).catch(() => null);
    if (stale()) return;
    const hops = (runRes && runRes.body && runRes.body.hops) || [];
    // The actor diagram walks only the actual hops: issuance when issued, then the
    // gateway exchange and, on success, backend. Nothing is mapped to NHI/grant/Cedar.
    const actorEdges = { "actor-grant": 0, "actor-exchange": 1, backend: 2 };
    for (let h = 0; h < hops.length && h < (actor ? 3 : 4); h++) {
      const hop = hops[h];
      if (actor && hop.stage === "actor-grant" && scenario.id === "actor-one-token") continue;
      if (stale()) return;
      setWalkIndex(h);
      colorEdge(actor ? actorEdges[hop.stage] : h + 2, hop.ok);
      await delay(600);
      if (stale()) return;
      if (!hop.ok) break;
    }
    if (stale()) return;
    setResult(runRes && runRes.body);
    setRunning(false);
    window.dispatchEvent(new CustomEvent("pfo:run-end", { detail: { ok: Boolean(runRes && runRes.status === 200) } }));
    if (runRes && onScenarioDone) onScenarioDone(runRes.body);
  };

  const onNodesChange = (changes) => setNodes((prev) => applyNodeChanges(changes, prev));

  return (
    <section className="card" data-testid="flow-sim">
      <h2>{diagram.title}</h2>
      <p className="hint">{diagram.lede}</p>
      <div className="flow-controls">
        <label htmlFor="tool-select">Tool: {actorFlow ? `fixed to ${chosenActor?.tool || tool}` : ""}</label>
        <select id="tool-select" value={tool} onChange={(e) => setTool(e.target.value)} disabled={actorFlow} aria-label="Tool:">
          {(actorFlow ? [chosenActor?.tool || "whoami"] : ["ListIndexTool", "SearchIndexTool", "ClusterHealthTool", "CountTool"]).map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <button type="button" className="btn-primary" disabled={running || !activeScenario} onClick={() => activeScenario && run(activeScenario)}>
          Simulate
        </button>
        <button type="button" onClick={reset} disabled={running}>
          Reset
        </button>
        {activeScenario?.id === "actor-group" ? (
          <label htmlFor="actor-outcome-select">Actor outcome (simulated):{" "}
            <select id="actor-outcome-select" value={actorOutcome} onChange={(e) => { setActorOutcome(e.target.value); onActorOutcome?.(e.target.value); }} data-testid="actor-outcome-select">
              {actorOptions.map((s) => <option key={s.id} value={s.id}>{s.label.replace("Two tokens (actor): ", "")}</option>)}
            </select>
          </label>
        ) : <span className="hint">Speed comes from the header control; Reset restores box positions.</span>}
      </div>
      <div className={`flow-canvas${actorFlow ? " flow-canvas--actor" : ""}`} style={{ height: compact ? 1180 : actorFlow ? 540 : 520 }}>
        <ReactFlow
          key={compact ? "actor-compact" : actorFlow ? "actor-wide" : "studio"}
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onNodeDragStop={(_, node) => setNodes((prev) => prev.map((n) => (n.id === node.id ? node : n)))}
          nodesDraggable
          edgeTypes={{ actor: StudioEdgeLabel }}
          nodesConnectable={false}
          fitView={!compact}
          defaultViewport={compact ? { x: 7, y: 70, zoom: 1 } : { x: 0, y: 0, zoom: 1 }}
          minZoom={compact ? 1 : 0.5}
          proOptions={{ hideAttribution: true }}
        >
          <Background />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      {result && (
        <div className={`run-result ${result.ok ? "ok" : "refused"}`} data-testid="run-result">
          <strong>{result.actorScenario ? `MOCK — ${result.ok ? "ALLOWED" : "REFUSED"}` : result.ok ? "ALLOWED" : "REFUSED"}</strong> (HTTP {result.http}) —{" "}
          {result.hops.map((h, i) => (
            <span key={i} className={h.ok ? "hop-ok" : "hop-bad"}>
              {h.stage}
              {i < result.hops.length - 1 ? " → " : ""}
            </span>
          ))}
          <p className="run-reason">{result.hops.at(-1).reason}</p>
          {result.actorScenario && (
            <div data-testid="actor-evidence">
              <p className="hint">Labels, not measurements: this entire result is a simulation computed by this lab. <code>Authorization</code> carries the subject (<code>sub</code> = user). <code>X-Actor-Token</code> is the actor issued by the same PingFederate client using client credentials; its type is <code>urn:ietf:params:oauth:token-type:access_token</code>.</p>
              <p className="hint">PingFederate—not the gateway—validates the actor during the gateway's exchange. No may-act rule is shown. SPIRE actors and a raw user subject token are outside this demo.</p>
              <Json value={result.headers} label="Mock gateway headers" testId="actor-headers" />
              {result.actorToken?.claims && <details><summary>Mock client-credentials actor</summary><Json value={result.actorToken.claims} label="Mock actor claims" testId="actor-claims" hot={["mock"]} /> sha256/8 {result.actorToken.hash}</details>}
              {result.backend && <details open><summary>Backend actor chain returned by the simulated gateway exchange</summary><Json value={result.backend} label="Mock backend actor chain" testId="actor-backend" hot={["mock"]} /></details>}
            </div>
          )}
          {result.token && result.token.claims && (
            <details>
              <summary>Token claims (mock, labelled)</summary>
              <Json value={result.token.claims} label="Token claims (mock)" testId="token-claims" hot={["mock"]} />
            </details>
          )}
        </div>
      )}
      <GatewayTrace
        source="mock"
        exchanges={result && result.trace ? [{ step: 1, title: result.actorScenario ? "Agent calls the gateway: tools/list, then whoami if accepted" : `Agent calls the gateway: tools/call ${result.tool}`, status: result.trace.response ? result.trace.response.status : null, trace: result.trace }] : []}
      />
    </section>
  );
}
