import { actorOf } from "./evidence/lanes.js";

// This lab's Console placement only. The actual run supplies the actors and hops;
// wide canvases separate identity, delegation and backend stages. Small screens
// keep the shared kit's compact two-column placement and full hop captions.
// Before a run these are only the lab's actors and protocol corridors: no hop,
// request, response, token or verdict. A completed run supplies its own graph.
export function consoleDefaultGraph(real = false) {
  const cast = real ? ["bff", "idp", "privilege", "mcp"] : ["bff", "idp", "gateway", "privilege", "mcp"];
  const columns = { bff: 0, idp: 1, gateway: 1, privilege: real ? 1 : 2, mcp: 2 };
  const rows = { bff: 0, idp: 0, gateway: 1, privilege: real ? 1 : 0, mcp: 1 };
  const routes = real ? [["bff", "idp"], ["privilege", "idp"], ["idp", "privilege"], ["privilege", "mcp"]]
    : [["bff", "idp"], ["bff", "gateway"], ["gateway", "privilege"], ["privilege", "mcp"]];
  return {
    nodes: cast.map((id) => ({ id, label: actorOf(id, real).label, group: actorOf(id).lane, x: columns[id] * 465, y: rows[id] * 120 })),
    edges: routes.map(([source, target], index) => ({ id: `neutral-${index}`, source, target, pending: true })),
  };
}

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
      // Actual hop IDs never collide with the neutral pre-run placeholders.
      // The first two identity calls share one bounded lower corridor: the default
      // second top detour places its caption above this two-row desktop canvas.
      id: `h${hop.n}`, source: hop.from, target: hop.to, hop,
      ...(!narrow && hop.from === "bff" && hop.to === "idp" ? { sourceHandle: "s-b", targetHandle: "t-b", sag: 28 } : {}),
    })),
  };
}
