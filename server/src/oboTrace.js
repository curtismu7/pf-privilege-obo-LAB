// "What Privilege did" for the simulated gateway call (POST /api/run). Every Mock trace is
// source 'mock' and every decision is 'checked': runChain() or runActorMock() computed each one, in the order it ran them. A check the
// chain never reached (an earlier one refused the call) is 'skipped'. The simulation has no wire, so the request is the tools/call the
// lab is asked to run (tool name only: it models no arguments) and the reply body is only what the simulation itself says (the
// backend's whoami on a 200, the observed plain-text actor exchange refusal on a 502, the JSON-RPC refusal on a Cedar block);
// the other refusals are a status with no body.
// The token is never shown, not even the garbage control (run records never hold a raw token): only its length.
import { mockTrace, bearerForDisplay } from "./gatewayTrace.js";

const NOT_REACHED = "not reached: an earlier check refused the call";

export function actorGatewayTrace({ token, actorToken, config, result }) {
  return mockTrace({
    url: `${config.gatewayHost}/${config.agentAppName}/mcp`,
    authorization: bearerForDisplay("<mock token>", () => token),
    rpc: { jsonrpc: "2.0", id: 1, method: "tools/list" },
    requestHeaders: actorToken ? { "X-Actor-Token": bearerForDisplay("<mock actor token>", () => actorToken), "X-Actor-Token-Type": "urn:ietf:params:oauth:token-type:access_token" } : {},
    status: result.http,
    headers: result.ok ? undefined : { "content-type": "text/plain; charset=utf-8", "content-length": "30" },
    body: result.ok ? { jsonrpc: "2.0", id: 1, result: { tools: [{ name: "whoami" }] } } : "backend token exchange failed\n",
    decisions: result.hops.filter((hop) => !(hop.control || (hop.stage === "actor-grant" && !actorToken))).map((hop) => ({ id: hop.stage, label: hop.stage, outcome: hop.ok ? "pass" : "fail", evidence: hop.reason })),
    record: result.hops.at(-1).reason,
  });
}

export function oboGatewayTrace({ token, tool, config, result }) {
  const hop = (stage) => result.hops.find((h) => h.stage === stage);
  const decide = (stage, id, label, passText) => {
    const h = hop(stage);
    if (!h) return { id, label, outcome: "skipped", evidence: NOT_REACHED };
    return h.ok ? { id, label, outcome: "pass", evidence: passText(h) } : { id, label, outcome: "fail", evidence: h.reason };
  };
  const decisions = [
    decide("nhi", "nhi", "Workload token (federated identity)", () => "issuer, signature, audience, required claims and lifetime all matched"),
    decide("grant", "grant", "Grant", (h) => `rule ${h.rule} matched the token's scope; it allows ${h.tools.length} tools`),
    decide("cedar", "cedar", "AI policy (Cedar)", () => `policies ${config.cedarPolicy.name}, ${config.cedarClaimPolicy.name} did not refuse ${tool}`),
    decide("backend", "backend", "Backend verification (Pass Agent Token)", () => "the backend verified the forwarded token and its audience")
  ];

  let body = null;
  if (result.ok) {
    const p = hop("backend").payload;
    body = { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: `whoami: iss=${p.iss}, act.sub=${p.act && p.act.sub}, sub=${p.sub}` }] } };
  } else if (result.http === 400) {
    body = { jsonrpc: "2.0", id: 1, error: { code: -32600, message: hop("cedar").reason } };
  }

  return mockTrace({
    url: `${config.gatewayHost}/${config.agentAppName}/mcp`,
    authorization: bearerForDisplay("<mock token>", () => token),
    rpc: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool } },
    status: result.http,
    body,
    decisions,
    record: result.hops.at(-1).reason
  });
}
