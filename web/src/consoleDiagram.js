import { actorOf } from "./evidence/lanes.js";

// This lab's Console placement only. The actual run supplies the actors and hops;
// wide canvases separate identity, delegation and backend stages. Small screens
// keep the shared kit's compact two-column placement and full hop captions.
export function consoleGraph(hops, width = 1200) {
  const cast = [];
  for (const hop of hops) for (const id of [hop.from, hop.to]) {
    if (id && !cast.includes(id)) cast.push(id);
  }
  const narrow = width <= 900;
  // Ordinary Mock has both gateway actors, unlike the three Real shapes.
  const twoGateways = cast.includes("privilege") && cast.includes("gateway");
  const at = (id, index) => {
    const stage = ({ bff: 0, browser: 0, idp: 1, privilege: 1, gateway: 1, mcp: 2 })[id];
    const column = twoGateways && id === "privilege" ? 2 : stage ?? index;
    const row = id === "gateway" || (!twoGateways && id === "privilege") || id === "mcp" ? 1 : stage === undefined ? 2 : 0;
    // Width is container geometry only, never a claim about an actor or a hop.
    const step = Math.max(360, (width - 270) / 2);
    // The kit initially mounts at 240px: 120 + its 56px actor fits both rows
    // before its route-fitting effect settles (185px left the second row outside).
    return [id, { x: column * step, y: row * 120 }];
  };
  return {
    nodes: cast.map((id, index) => {
      const [actor, position] = at(id, index);
      return { id: actor, label: actorOf(actor, true).label, group: actorOf(actor).lane, ...(narrow ? {} : position) };
    }),
    edges: hops.filter((hop) => hop.from !== hop.to && hop.verdict !== "skip").map((hop) => ({
      id: `h${hop.n}`, source: hop.from, target: hop.to, hop,
    })),
  };
}
