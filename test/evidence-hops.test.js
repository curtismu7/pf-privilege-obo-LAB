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
// Real token cards are deliberately derived from the server's explicit
// tokenView hop, never by decoding or listing original-token placeholders.
const newTokenCards = (hops) => hops.filter((hop) => hop.tokenView?.role === "New token").map((hop) => ({ role: hop.tokenView.role, raw: null, what: hop.tokenView.note, payload: hop.response.body.claims }));

const catalog = JSON.parse(readFileSync(new URL("../server/src/vendor/hop-catalog.json", import.meta.url), "utf8"));
const claims = { iss: "https://issuer.invalid", sub: "priya.nair", aud: "https://door.invalid/mcp", act: { sub: "agent-example" }, client_id: "agent-client-example", scope: "mcp" };
const summarizeToken = (raw) => ({ length: raw.length, hash: createHash("sha256").update(raw).digest("hex").slice(0, 8), claims: pf.decodePayload(raw) });

function valid(hops, mock, realIssued = false) {
  assert.deepEqual(hops.flatMap((h) => validateHop(h, catalog, { tokens: mock || realIssued || h.response?.body?.decoded ? "raw" : "redact" })), []);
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
      const actorRun = runActorMock({ scenario: scenario.id, config, summarizeToken });
      const run = { id: `actor-${scenario.id}`, ...actorRun };
      const hops = buildMockEvidence(run, { validate: true });
      valid(hops, true);
      assert.equal(hops.at(-1).verdict, scenario.id === "actor-garbage-actor" ? "deny" : "ok");
      assert.equal(hops.some((h) => h.kind === "sign-in"), false);
      assert.equal(hops.some((h) => h.kind === "token-exchange" && h.from === "bff"), false);
      assert.equal(hops.some((h) => h.kind === "actor-token"), true);
      assert.equal(hops.some((h) => h.kind === "token-exchange" && h.from === "gateway"), true);
      continue;
    }
    const audience = scenario.expect === "reject-audience" ? "https://enduser.example.com" : config.audience;
    const tokenAgent = scenario.expect === "block-cedar-actsub" ? SECOND_AGENT_ID : config.agentId;
    if (scenario.expect === "block-cedar-actsub") config.requiredClaims = { "act.sub": [config.agentId, SECOND_AGENT_ID], client_id: [config.agentClientId, SECOND_AGENT_ID] };
    const token = scenario.expect === "reject-signature" ? "garbage.token.value" : pf.mintOboToken({ user: scenario.expect === "reject-autonomous" ? config.agentId : "priya.nair", agent: tokenAgent, clientId: tokenAgent, audience, scope: scenario.scope, issuer: config.pfIssuer, actIsText: scenario.expect === "reject-act", withAct: scenario.expect !== "reject-autonomous" });
    const result = runChain({ token, tool: scenario.tool, config, verifyFn: pf.verify });
    const subject = scenario.id === "garbage" ? null : summarizeToken(pf.mintSubjectToken({ user: scenario.expect === "reject-autonomous" ? config.agentId : "priya.nair", clientId: tokenAgent, issuer: config.pfIssuer }));
    const run = { id: `mock-${scenario.id}`, ...result, token: summarizeToken(token), subjectToken: subject, scenario: scenario.id, trace: oboGatewayTrace({ token, tool: scenario.tool, config, result }) };
    const hops = buildMockEvidence(run, { validate: true });
    valid(hops, true);
    const expectedSkip = run.trace.decisions.filter((d) => d.outcome === "skipped").length;
    const issuerCalls = hops.filter((h) => h.kind === "sign-in" || (h.kind === "token-exchange" && h.from === "bff"));
    assert.equal(issuerCalls.length, scenario.id === "garbage" ? 0 : scenario.id === "autonomous" ? 1 : 2, scenario.id);
    assert.ok(hops.length >= 4, scenario.id);
    assert.equal(hops.filter((h) => h.verdict === "skip").length, expectedSkip, scenario.id);
    assert.equal(Boolean(hops.find((h) => h.verdict === "deny" || h.verdict === "error")), !result.ok);
    if (result.http === 400) assert.equal(hops.find((h) => h.kind === "authorize-decision").verdict, "deny");
    else if (result.ok) assert.equal(hops.at(-1).verdict, "ok");
    else {
      assert.equal(hops.at(-1).verdict, "skip");
      assert.ok(hops.some((h) => h.verdict === "deny"));
    }
  }
});

test("Mock Pass Agent Token: only the checks runChain computed become hops", () => {
  const run = { id: "mock-1", scenario: "cedar-block", ok: false, http: 400, tool: "SearchIndexTool", subjectToken: { hash: "subject1", claims: { ...claims, act: undefined } }, token: { hash: "access1", claims }, hops: [{ stage: "nhi", ok: true, reason: "issuer, audience and actor accepted" }, { stage: "grant", ok: true, reason: "grant matched" }, { stage: "cedar", ok: false, reason: "denied by scope-search-guard" }] };
  const hops = buildMockEvidence(run);
  assert.deepEqual(hops.map((h) => h.kind), ["sign-in", "token-exchange", "gateway-check", "policy-check", "authorize-decision"]);
  assert.deepEqual(hops.map((h) => h.verdict), ["ok", "ok", "ok", "ok", "deny"]);
  assert.equal(hops.at(-1).response.status, 400);
  assert.equal(hops.at(-1).basis, "checked");
  assert.equal(hops.some((h) => h.kind === "tool-dispatched"), false);
  valid(hops, true);
});

test("Mock one-token actor keeps its simulated subject-only comparison", () => {
  const run = { id: "actor-one-token", ...runActorMock({ scenario: "actor-one-token", config: { ...DEFAULT_CONFIG }, summarizeToken }) };
  assert.equal(run.actorToken, null, "this scenario sends no separate actor");
  const exchange = buildMockEvidence(run).find((hop) => hop.kind === "token-exchange" && hop.from === "gateway");
  const comparison = exchange.response.body.tokenClaimComparison;
  assert.equal(comparison.title, "What changed");
  assert.equal(exchange.response.body.simulated, true);
  assert.equal(comparison.rows.length, 6);
  assert.equal(comparison.rows.every((row) => Object.keys(row.incoming).join(",") === "subject"), true, "an absent actor invents no actor source column");
  assert.equal(comparison.rows.find((row) => row.name === "aud").status, "Changed");
  assert.equal(comparison.rows.find((row) => row.name === "act").incoming.subject.sub, "agent-client-example");
});

test("Mock two-token actor: separate subject and actor, then the observed 502 control; no backend hop", () => {
  const run = { id: "mock-actor", scenario: "actor-garbage-actor", actorScenario: true, ok: false, http: 502, tool: "whoami", token: { hash: "subject1", claims }, actorToken: { hash: "actor001", claims: { sub: "not-decoded" } }, headers: { Authorization: "Bearer <mock subject token>", "X-Actor-Token": "Bearer <mock garbage actor token>", "X-Actor-Token-Type": "urn:ietf:params:oauth:token-type:access_token" }, hops: [{ stage: "actor-grant", info: true, ok: true, control: true, reason: "Control: no PingFederate actor was issued" }, { stage: "actor-exchange", ok: false, reason: "Gateway HTTP 502 backend token exchange failed: the gateway did not validate it; the backend is not called." }], backend: null };
  const hops = buildMockEvidence(run);
  assert.deepEqual(hops.map((h) => h.kind), ["actor-token", "token-exchange"]);
  assert.equal(hops.at(-1).verdict, "deny");
  assert.equal(hops.at(-1).response.status, 502);
  assert.equal(hops.at(-1).response.body, "backend token exchange failed\n");
  assert.equal(hops.at(-1).response.headers["content-type"], "text/plain; charset=utf-8");
  assert.equal(hops.some((h) => h.kind === "tool-call" || h.kind === "tool-dispatched"), false);
  valid(hops, true);
});

test("Real frame states, skipped whoami and CONTROL completion are explicit", () => {
  for (const shape of ["agent", "gateway", "actor"]) {
    for (const f of [{ n: 1, id: "signin", state: "ok", summary: "Signed in" }, { n: 2, id: "exchange", state: "ok", summary: "Issued" }, { n: 3, id: "whoami", state: "skipped", summary: "Not reached" }, { n: 4, id: "refused", state: "refused", summary: shape === "actor" ? "HTTP 502" : "HTTP 401" }]) {
      const frame = f.id === "refused" ? { ...f, controlCompleted: true, response: { status: shape === "actor" ? 502 : 401 } } : f;
      const out = buildRealEvidence({ shape, frames: [frame] });
      assert.equal(out[0].verdict, f.state === "skipped" ? "skip" : "ok");
      if (f.id === "refused") { assert.equal(out[0].control, true); assert.match(out[0].title, /^CONTROL:/); assert.match(out[0].basis, /control reply observed/); }
      if (f.state === "skipped") { assert.doesNotMatch(out[0].title, /refused/); assert.doesNotMatch(out[0].note, /deliberately refused/); assert.match(out[0].note, /not reached/); if (f.id === "refused") assert.match(out[0].note, /CONTROL NOT RUN/); }
      if (f.id === "whoami") assert.equal(out[0].basis, "not run");
      valid(out, false);
    }
  }
});

test("Real upstream errors and legacy original-token fixtures expose neither originals nor secrets", async () => {
  const raw = "eyJhbGciOiJub25lIn0.eyJzdWIiOiJwcml5YS5uYWlyIiwiYWN0Ijp7InN1YiI6ImFnZW50LWV4YW1wbGUifX0.sig";
  const opaque = "upstream-secret-bearer-value";
  const request = { method: "POST", url: "https://issuer.invalid/as/token.oauth2", params: [{ name: "subject_token", value: raw }, { name: "Authorization", value: `Bearer ${opaque}` }, { name: "password", value: "fixture-password-8" }, { name: "client_secret", value: "fixture-client-secret-9" }, { name: "code_verifier", value: "fixture-code-verifier-10" }], headers: { "X-Actor-Token": `Bearer ${opaque}` } };
  const hops = buildRealEvidence({ shape: "agent", frames: [
    { n: 1, id: "signin", title: "Sign-in", state: "ok", summary: "Original subject issued", token: { raw, header: { alg: "none" }, claims: { sub: "original-user" } }, request, response: { status: 200 } },
    { n: 2, id: "exchange", title: "Exchange", state: "error", summary: `Bearer ${raw}; next Bearer ${opaque}`, request, response: { status: 401, error: raw, arbitraryOpaque: "unrecognized-response-secret-11" } },
  ] });
  assert.equal(hops[0].response.body.subject_token, undefined, "no issuance field carries an original token");
  assert.match(hops[0].response.body.issuance, /not shown/);
  assert.equal(hops[1].response.body.subject_token, undefined, "an unsuccessful exchange invents no issued token");
  const { request: exchangeRequest, response: exchangeResponse, ...exchangeFrame } = hops[1];
  assert.equal(exchangeRequest.params.find((p) => p.name === "subject_token").value, "[hidden]", "the exchange keeps its parameter name, not its credential");
  for (const encoded of [raw, opaque, "fixture-password-8", "fixture-client-secret-9", "fixture-code-verifier-10", "unrecognized-response-secret-11"]) assert.equal(JSON.stringify([exchangeFrame, exchangeResponse.body]).includes(encoded), false, "unsupported fixture text and error reflections stay out of the projection");
  const text = JSON.stringify(hops);
  for (const secret of [opaque, "fixture-password-8", "fixture-client-secret-9", "fixture-code-verifier-10", "unrecognized-response-secret-11"]) assert.equal(text.includes(secret), false);
  const allParams = hops.flatMap((hop) => hop.request.params || []);
  const allHeaders = hops.flatMap((hop) => Object.entries(hop.request.headers || {}));
  for (const name of ["password", "client_secret", "code_verifier"]) {
    assert.ok(allParams.some((p) => p.name === name && p.value === "[hidden]"), `${name} keeps its parameter name and hides its value`);
  }
  for (const name of ["Authorization", "X-Actor-Token"]) assert.ok(allHeaders.some(([key, value]) => key === name && value === "Bearer [hidden]"), `${name} stays a named hidden header outside this shape`);
  assert.equal(JSON.stringify(request).includes(raw), true, "fixture is not mutated");
  assert.deepEqual(newTokenCards(hops), []);
  const { runToJson } = await import("../web/src/agent-run/runFile.js");
  assert.equal(JSON.parse(runToJson({ hops })).hops[0].response.body.subject_token, undefined, "Save run never preserves issuance credentials");
  assert.equal(JSON.parse(runToJson({ hops })).hops[0].response.body.issuance, "Original token value and decode are not shown.");
  valid(hops, false, true);
  assert.deepEqual(hops.flatMap((hop) => validateHop(hop, catalog, { tokens: "redact" })), [], "the redacted projection remains schema-valid");
});

test("Gateway Evidence: observed whoami then inferred exchange, New token, backend; exactly one New-token card", () => {
  const backend = { verifiedBy: "stub-backend", subject: "priya.nair", actor: { sub: "agent-example" }, audience: "https://backend.invalid", scope: "mcp whoami:read", issuer: "https://issuer.invalid", clientId: "agent-client-example", ignored: "not copied" };
  const hops = buildRealEvidence({ shape: "gateway", frames: [
    { n: 1, id: "signin", state: "ok", summary: "Signed in", token: { hidden: true } },
    { n: 2, id: "exchange", state: "ok", summary: "Issued", token: { hidden: true } },
    { n: 3, id: "door", state: "ok", summary: "Door accepted", inferred: "Checks inferred." },
    { n: 4, id: "whoami", state: "ok", summary: "Backend answered", backend, request: { method: "POST", url: "https://door.invalid/mcp" }, response: { status: 200 } },
  ] });
  assert.equal(hops[3].basis, "backend whoami reply observed; no token decode");
  assert.deepEqual([hops[3].from, hops[3].to], ["bff", "privilege"], "the observed request is lab to Privilege, never a discarded self-loop");
  assert.equal(hops[3].request.url, "https://door.invalid/mcp");
  const inferred = hops.slice(4);
  assert.deepEqual(inferred.map((h) => [h.from, h.to]), [["privilege", "idp"], ["idp", "privilege"], ["privilege", "mcp"]]);
  assert.ok(inferred.every((h) => h.basis.startsWith("inferred") && /INFERRED/.test(h.note)));
  assert.deepEqual(inferred[0].request, {}, "the inferred exchange does not reuse the observed door request");
  const cards = newTokenCards(hops);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].role, "New token");
  assert.equal(cards[0].raw, null);
  assert.match(cards[0].what, /lab never held the new token/);
  assert.deepEqual(cards[0].payload, { sub: backend.subject, act: backend.actor, aud: backend.audience, scope: backend.scope, iss: backend.issuer, client_id: backend.clientId });
  assert.equal(JSON.stringify(cards).includes("not copied"), false);
  valid(hops, false);
  const actor = buildRealEvidence({ shape: "actor", frames: [{ n: 1, id: "whoami", state: "ok", backend, response: { status: 200 } }] });
  assert.equal(newTokenCards(actor).length, 1, "two-token runs have the same one backend New-token card");
  assert.ok(actor.slice(1).every((h) => h.basis.startsWith("inferred")));
  const withoutWhoami = buildRealEvidence({ shape: "gateway", frames: [{ n: 1, id: "door", state: "ok", backend }] });
  assert.equal(withoutWhoami.length, 1, "a door response alone does not invent a gateway exchange or token");
  assert.equal(newTokenCards(withoutWhoami).length, 0);
});

test("New-token issuer is backend-only; configured issuer never fills an omission", () => {
  const hops = buildRealEvidence({ shape: "gateway", issuer: "https://configured-issuer.invalid", tokenClaimComparison: { title: "What changed", rows: [{ name: "iss", incoming: { subject: "https://configured-issuer.invalid" }, outgoing: "not reported by the backend", status: "Not reported" }] }, frames: [{ n: 1, id: "whoami", state: "ok", title: "Backend answered", summary: "Backend answered", backend: { subject: "priya.nair" }, response: { status: 200 } }] });
  const card = newTokenCards(hops)[0];
  const projected = hops.find((hop) => hop.tokenView?.role === "New token");
  assert.deepEqual(card.payload, { sub: "priya.nair" }, "only claims the backend actually reported enter the card");
  assert.equal(JSON.stringify(hops).includes("configured-issuer.invalid"), true, "the comparison retains only the already-public projected claim fact");
  assert.equal(projected.response.body.tokenClaimComparison.rows[0].status, "Not reported");
  assert.equal(JSON.stringify(card.payload).includes("configured-issuer.invalid"), false);
  valid(hops, false);
});

test("Agent-side explicitly has no new gateway token or extra card, even if a hostile fixture claims whoami answered", () => {
  const agent = buildRealEvidence({ shape: "agent", frames: [{ n: 1, id: "door", state: "ok", summary: "Accepted" }] });
  assert.equal(agent.at(-1).title, "No new token from the gateway");
  assert.equal(agent.at(-1).verdict, "skip");
  assert.deepEqual(newTokenCards(agent), []);
  const hostileAgent = buildRealEvidence({ shape: "agent", frames: [{ n: 1, id: "whoami", state: "ok", backend: { subject: "original-user" } }] });
  assert.deepEqual(newTokenCards(hostileAgent), [], "Agent-side never invents a gateway replacement, even from a hostile fixture");
  const failed = buildRealEvidence({ shape: "actor", frames: [{ n: 1, id: "whoami", state: "error", summary: "No claims" }] });
  assert.equal(failed.length, 1);
  assert.deepEqual(newTokenCards(failed), []);
});

test("Successful actor run's CONTROL is not denial, but a direct actor refusal and a skipped CONTROL are not completed", () => {
  const skipped = buildRealEvidence({ shape: "actor", frames: [{ n: 6, id: "refused", state: "skipped", summary: "Skipped: an earlier step did not complete." }] })[0];
  assert.equal(skipped.verdict, "skip");
  assert.notEqual(skipped.fact, "control completed");
  assert.equal(skipped.title, "CONTROL not run: no made-up credential was sent");
  assert.match(skipped.note, /CONTROL NOT RUN/);
  assert.doesNotMatch(skipped.note, /deliberately refused/);
  const direct = buildRealEvidence({ shape: "actor", frames: [{ n: 6, id: "refused", state: "refused", response: { status: 401, error: "unauthorized" } }] })[0];
  assert.equal(direct.verdict, "deny");
  assert.notEqual(direct.fact, "control completed");
  assert.match(direct.label, /CONTROL: this deliberate call received a refusal/);
  assert.doesNotMatch(direct.title, /whoami not called/);
});

test("Successful actor run's CONTROL is not denial, but a non-control failure still is", () => {
  const control = buildRealEvidence({ shape: "actor", frames: [{ n: 6, id: "refused", state: "refused", summary: "HTTP 502", controlCompleted: true, response: { status: 502 } }] });
  assert.equal(control[0].verdict, "ok");
  assert.equal(control[0].fact, "control completed");
  assert.match(control[0].title, /whoami/);
  const failed = buildRealEvidence({ shape: "agent", frames: [{ n: 3, id: "door", state: "refused", summary: "Denied" }] });
  assert.equal(failed[0].verdict, "deny");
});
