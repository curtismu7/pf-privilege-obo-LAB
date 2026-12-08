import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { buildMockEvidence, buildRealEvidence } from "../server/src/evidenceHops.js";
import { validateHop } from "../server/src/vendor/hopDetail.mjs";
import { SCENARIOS } from "../server/src/scenarios.js";
import * as pf from "../server/src/pf.js";
import { DEFAULT_CONFIG, runChain, SECOND_AGENT_ID } from "../server/src/privilege.js";
import { runActorMock } from "../server/src/actorMock.js";
import { oboGatewayTrace } from "../server/src/oboTrace.js";

const catalog = JSON.parse(readFileSync(new URL("../server/src/vendor/hop-catalog.json", import.meta.url), "utf8"));
const claims = { iss: "https://issuer.invalid", sub: "priya.nair", aud: "https://door.invalid/mcp", act: { sub: "agent-example" }, client_id: "agent-client-example", scope: "mcp" };

const summarizeToken = (raw) => ({ length: raw.length, hash: createHash("sha256").update(raw).digest("hex").slice(0, 8), claims: pf.decodePayload(raw) });

function valid(hops, mock) {
  assert.deepEqual(hops.flatMap((h) => validateHop(h, catalog, { tokens: mock ? "raw" : "redact" })), []);
  for (const h of hops) {
    assert.equal(h.schema, "demo-hop/1");
    assert.equal(h.mock, mock);
    assert.equal(h.source, h.verdict === "skip" ? "not-run" : mock ? "mock" : "real");
  }
}

test("every catalog scenario produces only the checks computed by the actual Mock engine", () => {
  for (const scenario of SCENARIOS) {
    const config = { ...DEFAULT_CONFIG };
    if (scenario.group === "Two tokens (actor)") {
      const actorRun = runActorMock({ scenario: scenario.id, config, summarizeToken: summarizeToken });
      const run = { id: `actor-${scenario.id}`, ...actorRun };
      const hops = buildMockEvidence(run, { validate: true });
      valid(hops, true);
      assert.equal(hops.at(-1).verdict, scenario.id === "actor-garbage-actor" ? "deny" : "ok");
      assert.equal(hops.some((h) => h.kind === "sign-in"), false, "the actor engine did not observe an issuer sign-in");
      assert.equal(hops.some((h) => h.kind === "token-exchange" && h.from === "bff"), false, "the caller did not make an issuer exchange");
      assert.equal(hops.some((h) => h.kind === "actor-token"), true, "actor issuance is the actual first simulated operation");
      assert.equal(hops.some((h) => h.kind === "token-exchange" && h.from === "gateway"), true, "the gateway's computed exchange is retained");
      continue;
    }
    let audience = scenario.expect === "reject-audience" ? "https://enduser.example.com" : config.audience;
    const tokenAgent = scenario.expect === "block-cedar-actsub" ? SECOND_AGENT_ID : config.agentId;
    if (scenario.expect === "block-cedar-actsub") config.requiredClaims = { "act.sub": [config.agentId, SECOND_AGENT_ID], client_id: [config.agentClientId, SECOND_AGENT_ID] };
    const token = scenario.expect === "reject-signature" ? "garbage.token.value" : pf.mintOboToken({ user: scenario.expect === "reject-autonomous" ? config.agentId : "priya.nair", agent: tokenAgent, clientId: tokenAgent, audience, scope: scenario.scope, issuer: config.pfIssuer, actIsText: scenario.expect === "reject-act", withAct: scenario.expect !== "reject-autonomous" });
    const result = runChain({ token, tool: scenario.tool, config, verifyFn: pf.verify });
    const subject = scenario.id === "garbage" ? null : summarizeToken(pf.mintSubjectToken({ user: scenario.expect === "reject-autonomous" ? config.agentId : "priya.nair", clientId: tokenAgent, issuer: config.pfIssuer }));
    const run = { id: `mock-${scenario.id}`, ...result, token: summarizeToken(token), subjectToken: subject, scenario: scenario.id, trace: oboGatewayTrace({ token, tool: scenario.tool, config, result }) };
    const hops = buildMockEvidence(run, { validate: true });
    valid(hops, true);
    const checks = result.hops.filter((h) => ["nhi", "grant", "cedar"].includes(h.stage));
    const expectedSkip = run.trace.decisions.filter((d) => d.outcome === "skipped").length;
    const issuerCalls = hops.filter((h) => h.kind === "sign-in" || (h.kind === "token-exchange" && h.from === "bff"));
    assert.equal(issuerCalls.length, scenario.id === "garbage" ? 0 : scenario.id === "autonomous" ? 1 : 2, `${scenario.id}: only actual issuer mint/exchange operations appear`);
    assert.ok(hops.length >= 4, scenario.id);
    assert.equal(hops.filter((h) => h.verdict === "skip").length, expectedSkip, scenario.id);
    const refused = hops.find((h) => h.verdict === "deny" || h.verdict === "error");
    assert.equal(Boolean(refused), !result.ok);
    if (result.http === 400) assert.equal(hops.find((h) => h.kind === "authorize-decision").verdict, "deny");
    else if (result.ok) assert.equal(hops.at(-1).verdict, "ok");
    else {
      assert.equal(hops.at(-1).verdict, "skip");
      assert.ok(hops.some((h) => h.verdict === "deny"));
    }
  }
});

test("Mock Pass Agent Token: only the checks runChain computed become hops", () => {
  const run = {
    id: "mock-1", scenario: "cedar-block", ok: false, http: 400, tool: "SearchIndexTool",
    subjectToken: { hash: "subject1", claims: { ...claims, act: undefined } },
    token: { hash: "access1", claims },
    hops: [
      { stage: "nhi", ok: true, reason: "issuer, audience and actor accepted" },
      { stage: "grant", ok: true, reason: "grant matched" },
      { stage: "cedar", ok: false, reason: "denied by scope-search-guard" },
    ],
  };
  const hops = buildMockEvidence(run);
  assert.deepEqual(hops.map((h) => h.kind), ["sign-in", "token-exchange", "gateway-check", "policy-check", "authorize-decision"]);
  assert.deepEqual(hops.map((h) => h.verdict), ["ok", "ok", "ok", "ok", "deny"]);
  assert.equal(hops.at(-1).response.status, 400);
  assert.equal(hops.at(-1).basis, "checked");
  assert.equal(hops.some((h) => h.kind === "tool-dispatched"), false);
  valid(hops, true);
});

test("Mock two-token actor: separate subject and actor, then the observed 502 control; no backend hop", () => {
  const run = {
    id: "mock-actor", scenario: "actor-garbage-actor", actorScenario: true, ok: false, http: 502, tool: "whoami",
    token: { hash: "subject1", claims },
    actorToken: { hash: "actor001", claims: { sub: "not-decoded" }, note: "mock token; body stays server-side" },
    headers: { Authorization: "Bearer <mock subject token>", "X-Actor-Token": "Bearer <mock garbage actor token>", "X-Actor-Token-Type": "urn:ietf:params:oauth:token-type:access_token" },
    hops: [
      { stage: "actor-grant", info: true, ok: true, control: true, reason: "Control: no PingFederate actor was issued" },
      { stage: "actor-exchange", ok: false, reason: "Gateway HTTP 502 backend token exchange failed: the gateway did not validate it; the backend is not called." },
    ],
    backend: null,
  };
  const hops = buildMockEvidence(run);
  assert.deepEqual(hops.map((h) => h.kind), ["actor-token", "token-exchange"]);
  assert.equal(hops.at(-1).verdict, "deny");
  assert.equal(hops.at(-1).response.status, 502);
  assert.equal(hops.at(-1).response.body, "backend token exchange failed\n");
  assert.equal(hops.at(-1).response.headers["content-type"], "text/plain; charset=utf-8");
  assert.equal(hops.some((h) => h.kind === "tool-call" || h.kind === "tool-dispatched"), false);
  valid(hops, true);
});

test("Map every Real frame, including skipped frames and an actor refusal, one-for-one", async () => {
  const { buildRealEvidence: project } = await import("../server/src/evidenceHops.js");
  for (const shape of ["agent", "gateway", "actor"]) {
    for (const f of [
      { n: 1, id: "signin", state: "ok", summary: "Signed in", token: { claims: { sub: "user" } } },
      { n: 2, id: "exchange", state: "ok", summary: "Issued", token: { claims: { sub: "user" } } },
      { n: 3, id: shape === "actor" ? "actor-grant" : "door", state: "skipped", summary: "Not reached" },
      { n: 4, id: "refused", state: "refused", summary: shape === "actor" ? "HTTP 502" : "HTTP 401" },
    ]) {
      const out = project({ frames: [f] });
      assert.equal(out.length, 1);
      valid(out, false);
      assert.equal(out[0].verdict, f.state === "skipped" ? "skip" : f.state === "refused" ? "deny" : "ok");
      assert.ok(out[0].note.includes(f.summary));
      assert.equal(out[0].source, f.state === "skipped" ? "not-run" : "real");
    }
  }
});

test("Real upstream error text cannot copy a bearer token into Evidence notes or narrative", () => {
  const raw = "eyJhbGciOiJub25lIn0.eyJzdWIiOiJwcml5YS5uYWlyIiwiYWN0Ijp7InN1YiI6ImFnZW50LWV4YW1wbGUifX0.sig";
  const opaque = "upstream-secret-bearer-value";
  const hops = buildRealEvidence({ frames: [
    { n: 1, id: "exchange", title: "Subject exchange", state: "error", summary: `PingFederate refused: Bearer ${raw}; next Bearer ${opaque}` },
  ] });
  assert.equal(JSON.stringify(hops).includes(raw), false);
  assert.equal(JSON.stringify(hops).includes(opaque), false);
  assert.match(hops[0].note, /Bearer \[redacted\]/);
  assert.doesNotMatch(hops[0].note, /not-a-token/);
  valid(hops, false);
});

test("Real frames: one redacted hop per frame, no invented gateway stages or decision", () => {
  const raw = "eyJhbGciOiJub25lIn0.eyJzdWIiOiJwcml5YS5uYWlyIiwiYWN0Ijp7InN1YiI6ImFnZW50LWV4YW1wbGUifX0.sig";
  const run = {
    shape: "gateway",
    frames: [
      { n: 1, id: "signin", title: "Person signs in", state: "ok", summary: "PingFederate issued an ID token.", token: { raw, hash: "subject1", length: raw.length, lifetimeSec: 300, kind: "ID token", claims: { sub: "priya.nair" } }, request: { method: "GET", url: "https://issuer.invalid/as/authorization.oauth2", params: [{ name: "client_id", value: "signin-example" }] }, response: { status: 200 } },
      { n: 2, id: "exchange", title: "Subject exchange", state: "ok", summary: "PingFederate issued an OBO access token; no actor_token was sent.", token: { raw, hash: "access1", length: raw.length, lifetimeSec: 300, kind: "access token", claims }, request: { method: "POST", url: "https://issuer.invalid/as/token.oauth2", params: [{ name: "subject_token", value: raw }, { name: "resource", value: "https://door.invalid/mcp" }] }, response: { status: 200 } },
      { n: 3, id: "door", title: "Door tools/list", state: "ok", summary: "The door accepted tools/list.", inferred: "Accepted. Issuer, audience and claims checks are inferred, not reported.", request: { method: "POST", url: "https://door.invalid/mcp", params: [{ name: "Authorization", value: `Bearer ${raw}` }] }, response: { status: 200, tools: ["whoami"] } },
      { n: 4, id: "whoami", title: "Backend whoami", state: "ok", summary: "The backend answered through the gateway.", backend: { verifiedBy: "mock backend", subject: "priya.nair", actor: { sub: "agent-example" } }, request: { method: "POST", url: "https://door.invalid/mcp", params: [{ name: "tool", value: "whoami" }] }, response: { status: 200 } },
      { n: 5, id: "refused", title: "Made-up-token control", state: "refused", summary: "The door refused a made-up token.", request: { method: "POST", url: "https://door.invalid/mcp", params: [{ name: "Authorization", value: "Bearer not-a-valid-token" }] }, response: { status: 401, challenge: { present: true, resource_metadata: "https://door.invalid/oauth-protected-resource/mcp" } } },
    ],
  };
  const before = JSON.stringify(run.frames);
  const hops = buildRealEvidence(run);
  assert.deepEqual(hops.map((h) => h.kind), ["sign-in", "token-exchange", "tools-list", "tool-call", "tools-list"]);
  assert.deepEqual(hops.map((h) => h.verdict), ["ok", "ok", "ok", "ok", "deny"]);
  assert.deepEqual(hops.at(-1).response.status, 401);
  assert.ok(hops[2].note.includes("Inferred, not reported"));
  for (const h of hops) { assert.equal(h.stages, undefined); assert.equal(h.decision, undefined); }
  assert.equal(JSON.stringify(run.frames), before, "the existing raw-token frames stay unchanged");
  const text = JSON.stringify(hops);
  assert.equal(text.includes(raw), false);
  assert.equal(text.includes("not-a-valid-token"), false);
  assert.equal(text.includes(claims.sub), true, "decoded claims remain teaching evidence");
  assert.equal(hops[3].response.body.backend.actor.sub, "agent-example");
  valid(hops, false);
});
