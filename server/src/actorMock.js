// The gateway-OBO actor scenario, computed entirely in-process. This is not Pass Agent
// Token: the mock gateway models its own PingFederate exchange. Raw tokens remain server-side.
import * as pf from "./pf.js";
import { actorGatewayTrace } from "./oboTrace.js";

export const isActorScenario = (scenario) => ["actor-one-token", "actor-two-tokens", "actor-garbage-actor"].includes(scenario);
export const actorSubject = () => "privilege-gw-obo";

export function runActorMock({ scenario, config, summarizeToken }) {
  const { pfIssuer: issuer, audience, agentClientId: clientId, agentId: agent } = config;
  const garbage = scenario === "actor-garbage-actor";
  const subject = pf.mintOboToken({ user: "priya.nair", agent, clientId, audience, scope: "mcp whoami:read", issuer });
  const actorToken = scenario === "actor-one-token" ? null : garbage ? "garbage.token.value" : pf.mintOboToken({ user: agent, clientId, audience, scope: "mcp", issuer, withAct: false });
  const actorVerified = actorToken ? pf.verify(actorToken) : null;
  const actorClaims = actorVerified?.ok ? actorVerified.payload : null;
  const garbageReason = actorToken && (!actorVerified.ok || actorVerified.payload.mock !== true) ? (actorVerified.ok ? "not a mock token issued by this PingFederate" : actorVerified.reason) : null;
  const hops = [{ stage: "actor-grant", ok: true, info: true, control: garbage, reason: garbage ? "Control: no PingFederate actor was issued; the deliberately malformed actor goes straight to the simulated exchange" : actorToken ? "Simulated: the same PingFederate client issued a client-credentials actor token; this is an issuance, not a decision" : "No actor token is sent" }];
  let backend = null;
  if (garbageReason) {
    hops.push({ stage: "actor-exchange", ok: false, reason: `Gateway HTTP 502 backend token exchange failed: the simulated PingFederate exchange received X-Actor-Token as actor_token and refused ${garbageReason}. The gateway did not validate it; the backend is not called.` });
  } else {
    const actor = { sub: actorToken ? actorClaims.sub : actorSubject(config), act: { sub: agent } };
    const exchanged = pf.mintOboToken({ user: "priya.nair", agent: actor.sub, clientId, audience: "mock-backend-audience", scope: "mcp whoami:read", issuer, actor: agent });
    const claims = pf.decodePayload(exchanged);
    backend = { verifiedBy: "mock backend", issuer: claims.iss, subject: claims.sub, audience: claims.aud, clientId: claims.client_id, scope: claims.scope, actor: claims.act };
    hops.push({ stage: "actor-exchange", ok: true, reason: `Simulated: the gateway sent ${actorToken ? "X-Actor-Token as actor_token to" : "no actor_token to"} PingFederate. ${actorToken ? "PingFederate validated it; the gateway did not." : "The gateway names itself as the current actor; the original agent is nested."} There is no may-act rule.` });
    hops.push({ stage: "backend", ok: true, reason: `Simulated backend whoami: act.sub=${backend.actor.sub}, nested act.sub=${backend.actor.act.sub}, sub=${backend.subject}` });
  }
  const result = { ok: !garbageReason, http: garbageReason ? 502 : 200, hops };
  return {
    tool: "whoami", http: result.http, ok: result.ok, hops,
    token: summarizeToken(subject),
    subjectToken: null, actorToken: actorToken ? { ...summarizeToken(actorToken), controls: ["issuance"] } : null,
    headers: {
      Authorization: "Bearer <mock subject token>",
      ...(actorToken ? { "X-Actor-Token": `Bearer <mock ${garbage ? "garbage " : ""}actor token>`, "X-Actor-Token-Type": "urn:ietf:params:oauth:token-type:access_token" } : {}),
    },
    backend,
    trace: actorGatewayTrace({ token: subject, actorToken, config, result }),
    actorScenario: true,
  };
}
