// Studio diagram (rule 17): loaded from data/diagram.json (diagram-studio/1 schema),
// no hand-built nodes/edges in the component. The ReactFlow canvas renders the
// studio's nodes/edges; Simulate walks the studio steps.
import diagram from "../../data/diagram.json";
import actorDiagram from "../../data/actor-diagram.json";

export function getDiagram() {
  return diagram;
}

export function getActorDiagram() {
  return actorDiagram;
}
