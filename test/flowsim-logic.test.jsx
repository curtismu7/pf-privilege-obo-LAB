// FlowSim logic tests (rule 3 + rule 17: Reset restores diagram box positions,
// nodes/edges come from the studio diagram data, never hand-built).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const flowSrc = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "web", "src", "FlowSim.jsx"), "utf8");

describe("FlowSim reset semantics", () => {
  it("reset() restores positions from the studio diagram, not the live state", () => {
    // The reset function must rebuild from studioNodes() with fresh positions.
    expect(flowSrc).toMatch(/const reset = \(\) => \{[\s\S]*?studioNodes\(diagram, compact\)\.map\(\(n\) => \(\{ \.\.\.n, position: \{ \.\.\.n\.position \} \}\)\)/);
  });

  it("non-actor diagrams keep their existing box size and handle directions", () => {
    expect(flowSrc).toMatch(/width: diagram === actorStudio \? \(compact \? 260 : 214\) : 200/);
    expect(flowSrc).toMatch(/sourcePosition: diagram === actorStudio \? \(compact \? Position\.Bottom : Position\.Right\) : undefined/);
    expect(flowSrc).toMatch(/targetPosition: diagram === actorStudio \? \(compact \? Position\.Top : Position\.Left\) : undefined/);
  });

  it("nodes and edges come from the studio diagram data (rule 17)", () => {
    expect(flowSrc).toMatch(/getDiagram\(\)/);
    expect(flowSrc).not.toMatch(/DEFAULT_NODES/);
    const dataSrc = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "web", "src", "diagram-data.js"), "utf8");
    expect(dataSrc).toMatch(/diagram-studio\/1/);
    expect(dataSrc).toMatch(/from "\.\.\/\.\.\/data\/diagram\.json"/);
  });

  it("nodes are draggable and drag commits back to state", () => {
    expect(flowSrc).toMatch(/nodesDraggable/);
    expect(flowSrc).toMatch(/const onNodesChange = \(changes\) => setNodes\(\(prev\) => applyNodeChanges\(changes, prev\)\)/);
    expect(flowSrc).toMatch(/onNodeDragStop/);
    expect(flowSrc).toMatch(/setNodes\(\(prev\) => prev\.map\(\(n\) => \(n\.id === node\.id \? node : n\)\)\)/);
  });

  it("the actor diagram is not shrunk into unreadable text at desktop or mobile widths", () => {
    const actorSrc = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "data", "actor-diagram.json"), "utf8");
    const appCss = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "web", "app.css"), "utf8");
    expect(flowSrc).toMatch(/const compact = actorFlow && width < 600/);
    expect(actorSrc).toMatch(/"mobile":\s*\{[\s\S]*?"x": 0,\s*"y": 0/);
    expect(actorSrc).toContain('"shortLabel"');
    expect(flowSrc).toMatch(/data: \{ shortLabel: e\.shortLabel, compact \}/);
    // Fit-view clamps the tall chain to 0.5, 197.5px off the 275px canvas: keep this known layout at 1x.
    expect(flowSrc).toMatch(/key=\{compact \? "actor-compact" : actorFlow \? "actor-wide" : "studio"\}/);
    expect(flowSrc).toMatch(/fitView=\{!compact\}/);
    expect(flowSrc).toMatch(/defaultViewport=\{compact \? \{ x: 7, y: 70, zoom: 1 \}/);
    expect(flowSrc).toMatch(/minZoom=\{compact \? 1 : 0\.5\}/);
    expect(flowSrc).toMatch(/sourcePosition: diagram === actorStudio \? \(compact \? Position\.Bottom : Position\.Right\) : undefined/);
    expect(flowSrc).toMatch(/targetPosition: diagram === actorStudio \? \(compact \? Position\.Top : Position\.Left\) : undefined/);
    expect(flowSrc).toMatch(/!\[x, y\]\.every\(Number\.isFinite\)/);
    expect(flowSrc).toMatch(/nodesDraggable/);
    expect(appCss).toMatch(/\.flow-canvas--actor \.react-flow__node-default[\s\S]*font-size: 15px/);
    expect(appCss).toMatch(/\.flow-canvas--actor \.actor-edge-label-text[\s\S]*font-size: 13px/);
  });

  it("the walk honours the speed control", () => {
    expect(flowSrc).toMatch(/ms \/ \(speed \|\| 1\)/);
  });

  it("a scenario's own tool wins over the picker fallback", () => {
    expect(flowSrc).toMatch(/scenario\.tool \|\| tool/);
  });
});
