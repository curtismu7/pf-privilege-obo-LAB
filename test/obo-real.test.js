// Real OBO run, against an in-process stand-in for PingFederate and the two doors (loopback only: nothing leaves the machine).
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHash } from "node:crypto";
import { buildRealEvidence } from "../server/src/evidenceHops.js";
import { observeRealRun, buildRunRecord } from "../server/src/runLog.js";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { oboConfig, publicView, runReal, parseSettings, MADE_UP_TOKEN } from "../server/src/oboReal.js";
import { stop, startVerified } from "./test-helpers.js";
import { buildServer } from "../server/src/index.js";
import { assertRunObservability } from "../server/src/runObservability.js";
import { ElasticsearchReader } from "../server/src/runObservabilityReaders.js";

const PASSWORD = "stub-user-password-1";
const AGENT_SECRET = "stub-agent-secret-2";
const SIGNIN_SECRET = "stub-signin-secret-3";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (payload) => knob.opaqueTokens ? "?" : `${b64({ alg: "none" })}.${b64(payload)}.sig`;
const basicOf = (id, s) => `Basic ${Buffer.from(`${id}:${s}`).toString("base64")}`;

let stub; let base; const minted = new Set(); let lastExchange = null; let challenge = null;
const hits = {}; let lastSignInAuth = null;
let actorGrantPosts = [];
let actorToolsPosts = [];
let actorWhoamiPosts = [];
const knob = { flowDelayMs: 0, exchangedToken: null, exchangeEcho: false, exchangeEchoOpaque: null, exchangeReflection: null, exchangeEchoNonString: false, exchangeFail: false, exchangeCode: null, exchangeStatus: 400, doorMode: "ok", delayMs: 0, refusalEcho: false, actorControlStatus: 0, actorControlBody: null, actorOpaqueToken: null, actorGrantNonString: false, actorGrantFail: false, actorGrantEmpty: false, opaqueTokens: false, opaqueSubject: null, backendCredentialReflection: false, backendCredentialValue: null, hostileToolName: false, credentialToolName: false, challengeCredential: false, backendCredentialKey: false, backendPayload: null };
const resetKnobs = () => {
  Object.assign(knob, { flowDelayMs: 0, exchangedToken: null, exchangeEcho: false, exchangeEchoOpaque: null, exchangeReflection: null, exchangeEchoNonString: false, exchangeFail: false, exchangeCode: null, exchangeStatus: 400, doorMode: "ok", delayMs: 0, refusalEcho: false, actorControlStatus: 0, actorControlBody: null, actorOpaqueToken: null, actorGrantNonString: false, actorGrantFail: false, actorGrantEmpty: false, opaqueTokens: false, opaqueSubject: null, backendCredentialReflection: false, backendCredentialValue: null, hostileToolName: false, credentialToolName: false, challengeCredential: false, backendCredentialKey: false, backendPayload: null });
  actorGrantPosts = [];
  actorToolsPosts = [];
  actorWhoamiPosts = [];
  minted.clear();
};

function reply(res, status, body, headers = {}) {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}
const readBody = (req) => new Promise((resolve) => { let t = ""; req.on("data", (c) => { t += c; }); req.on("end", () => resolve(t)); });

before(async () => {
  stub = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const body = await readBody(req);
    hits[url.pathname] = (hits[url.pathname] || 0) + 1;
    if (knob.delayMs && url.pathname === "/as/token.oauth2") await new Promise((r) => setTimeout(r, knob.delayMs));
    if (url.pathname === "/as/authorization.oauth2") { challenge = url.searchParams.get("code_challenge"); return reply(res, 200, { id: "flow-abc-123", status: "USERNAME_PASSWORD_REQUIRED" }, { "set-cookie": "ST=1; Path=/" }); }
    if (knob.flowDelayMs && url.pathname.startsWith("/pf-ws/authn/flows/")) await new Promise((r) => setTimeout(r, knob.flowDelayMs));
    if (url.pathname === "/pf-ws/authn/flows/flow-abc-123") {
      if (req.headers["x-xsrf-header"] !== "PingFederate") return reply(res, 400, { code: "INVALID_REQUEST" });
      const b = JSON.parse(body);
      if (b.password !== PASSWORD) return reply(res, 400, { code: "VALIDATION_ERROR", message: `bad password ${b.password}` });
      return reply(res, 200, { status: "COMPLETED", authorizeResponse: { code: "code-1" } });
    }
    if (url.pathname === "/as/token.oauth2") {
      const p = new URLSearchParams(body);
      if (p.get("grant_type") === "authorization_code") {
        lastSignInAuth = req.headers.authorization ? "basic" : p.get("client_secret") ? "post" : "none";
        if (req.headers.authorization && req.headers.authorization !== basicOf("signin-client", SIGNIN_SECRET)) return reply(res, 401, { error: "invalid_client" });
        if (p.get("client_secret") && p.get("client_secret") !== SIGNIN_SECRET) return reply(res, 401, { error: "invalid_client" });
        if (createHash("sha256").update(p.get("code_verifier")).digest("base64url") !== challenge) return reply(res, 400, { error: "invalid_grant" });
        const now = Math.floor(Date.now() / 1000);
        const subject = knob.opaqueTokens ? jwt({}) : knob.opaqueSubject === "non-string" ? { authorization: SIGNIN_SECRET } : knob.opaqueSubject ?? jwt({ iss: base, sub: "stub-user", aud: "signin-client", iat: now, exp: now + 300 });
        if (typeof subject === "string") minted.add(subject);
        return reply(res, 200, { id_token: subject });
      }
      if (req.headers.authorization !== basicOf("agent-client", AGENT_SECRET)) return reply(res, 401, { error: "invalid_client" });
      if (p.get("grant_type") === "client_credentials") {
        actorGrantPosts.push(Object.fromEntries(p));
        if (knob.actorGrantFail) return reply(res, 400, { error: "invalid_client" });
        if (knob.actorGrantEmpty) return reply(res, 200, { token_type: "Bearer" });
        if (knob.actorGrantNonString) return reply(res, 200, { access_token: { authorization: AGENT_SECRET }, token_type: "Bearer" });
        const now = Math.floor(Date.now() / 1000);
        const actor = knob.actorOpaqueToken ?? jwt({ iss: base, sub: "agent-client", aud: `${base}/gw/mcp`, scope: p.get("scope"), iat: now, exp: now + 300 });
        minted.add(actor);
        return reply(res, 200, { access_token: actor, token_type: "Bearer" });
      }
      if (knob.exchangeCode) return reply(res, knob.exchangeStatus, { error: knob.exchangeCode });
      if (knob.exchangeEchoOpaque) return reply(res, 400, { error: "invalid_request", error_description: `Rejected an unlabelled opaque original: ${p.get("subject_token")} / ${encodeURIComponent(p.get("subject_token"))}` });
      if (knob.exchangeReflection) return reply(res, 400, { error: "invalid_request", error_description: knob.exchangeReflection });
      if (knob.exchangeEchoNonString) return reply(res, 200, { access_token: { authorization: AGENT_SECRET }, token_type: "Bearer" });
      if (knob.exchangeEcho) return reply(res, 400, { error: "invalid_request", error_description: `the secret was ${AGENT_SECRET}, Authorization: Basic ${Buffer.from("upstream-client:upstream-secret").toString("base64")} and the password ${PASSWORD}` });
      if (knob.exchangeFail) return reply(res, 400, { error: "invalid_target", error_description: "audience value is invalid" });
      lastExchange = Object.fromEntries(p);
      const target = p.get("audience") || p.get("resource");
      const now = Math.floor(Date.now() / 1000);
      const t = knob.exchangedToken ?? jwt({ iss: base, sub: "stub-user", aud: target, client_id: "agent-client", act: { sub: "agent-client" }, scope: p.get("scope"), iat: now, exp: now + 3600 });
      minted.add(t);
      return reply(res, 200, { access_token: t, token_type: "Bearer" });
    }
    if (url.pathname === "/redirect/mcp") return reply(res, 302, "", { location: `${base}/agent/mcp` });
    if (url.pathname === "/agent/mcp" || url.pathname === "/gw/mcp") {
      const bearer = String(req.headers.authorization || "").replace(/^Bearer /, "");
      const rpc = JSON.parse(body);
      if (url.pathname === "/gw/mcp" && (req.headers["x-actor-token"] || "").startsWith("Bearer ")) {
        const record = { authorization: req.headers.authorization, actor: req.headers["x-actor-token"], actorType: req.headers["x-actor-token-type"], body };
        if (req.headers["x-actor-token"] === `Bearer ${MADE_UP_TOKEN}` && minted.has(bearer)) return knob.actorControlStatus ? reply(res, knob.actorControlStatus, { error: "forbidden" }, { "www-authenticate": 'Bearer realm="stub"' }) : reply(res, 502, knob.actorControlBody ?? "backend token exchange failed\n", { "content-type": "text/plain; charset=utf-8" });
        if (rpc.method === "tools/list") actorToolsPosts.push(record);
        if (rpc.method === "tools/call") actorWhoamiPosts.push(record);
      }
      if (knob.doorMode === "refuse-real" && minted.has(bearer)) return reply(res, 403, { error: "forbidden" }, { "www-authenticate": 'Bearer realm="stub"' });
      if (knob.doorMode === "500" && minted.has(bearer)) return reply(res, 500, { error: "boom" });
      if (knob.doorMode === "rpc-error" && minted.has(bearer)) return reply(res, 200, { jsonrpc: "2.0", id: 1, error: { code: -32000, message: "tool listing failed" } });
      if (knob.doorMode === "html" && minted.has(bearer)) return reply(res, 200, "<html>login</html>", { "content-type": "text/html" });
      if (!minted.has(bearer)) return reply(res, 401, { error: "unauthorized", error_description: knob.refusalEcho ? `Bearer token required (saw ${PASSWORD})` : "Bearer token required" }, { "www-authenticate": `Bearer realm="stub", resource_metadata="${base}/.well-known/oauth-protected-resource${url.pathname}${knob.challengeCredential ? `/echo/${encodeURIComponent(knob.opaqueSubject)}` : ""}"` });
      if (knob.doorMode === "sse") {
        const msg = rpc.method === "tools/list" ? { jsonrpc: "2.0", id: rpc.id, result: { tools: [{ name: "OnlyTool" }] } } : { jsonrpc: "2.0", id: rpc.id, result: { content: [{ type: "text", text: JSON.stringify({ verifiedBy: "stub-backend", subject: "stub-user", audience: "backend-aud", actor: { sub: "gateway-client" } }) }] } };
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write(`data: ${JSON.stringify({ jsonrpc: "2.0", method: "notifications/message", params: { level: "info" } })}\n\n`);
        // The notification is flushed alone; the reply follows in a later chunk. Ending the read at the first message would lose it.
        return setTimeout(() => res.end(`data: ${JSON.stringify(msg)}\n\n`), 80);
      }
      if (knob.doorMode === "whoami-true" && rpc.method === "tools/call") return reply(res, 200, { jsonrpc: "2.0", id: rpc.id, result: { content: [{ type: "text", text: "true" }] } });
      if (rpc.method === "tools/list") return reply(res, 200, { jsonrpc: "2.0", id: rpc.id, result: { tools: url.pathname === "/agent/mcp" ? knob.credentialToolName ? [{ name: knob.opaqueSubject }, { name: "ValidTool" }] : knob.hostileToolName ? [{ name: "invalid tool reflected synthetic-subject-long" }, { name: "ValidTool" }] : [{ name: "ListTool" }, { name: "SearchTool" }, { name: "CountTool" }] : [{ name: "whoami" }] } });
      if (rpc.method === "tools/call") {
        const explicitActor = String(req.headers["x-actor-token"] || "").startsWith("Bearer ");
        const seen = { verifiedBy: "stub-backend", issuer: base, subject: knob.backendCredentialValue ?? (knob.backendCredentialReflection ? "synthetic%2fopaque%20original" : "stub-user"), audience: "backend-aud", clientId: "agent-client", scope: "mcp whoami:read", actor: knob.backendCredentialKey ? { [knob.opaqueSubject]: "ordinary-value", sub: "agent-client" } : { sub: knob.backendCredentialReflection ? "synthetic+opaque+original" : explicitActor ? "agent-client" : "privilege-gw-obo", act: { sub: "agent-client" } }, claims: { secret_looking: "must-not-be-copied" } };
        return reply(res, 200, { jsonrpc: "2.0", id: rpc.id, result: { content: [{ type: "text", text: JSON.stringify(knob.backendPayload ?? seen) }] } });
      }
    }
    return reply(res, 404, {});
  });
  await new Promise((r) => stub.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${stub.address().port}`;
});
after(() => stop(stub));
beforeEach(() => resetKnobs());

const settings = () => `PFO_USER_NAME=stub-user
PFO_USER_PASSWORD=${PASSWORD}
PFO_OBO_ISSUER=${base}
PFO_OBO_SIGNIN_CLIENT=signin-client
PFO_OBO_SIGNIN_SECRET=${SIGNIN_SECRET}
PFO_OBO_REDIRECT_URI=http://127.0.0.1:1/callback
PFO_OBO_AGENT_CLIENT=agent-client
PFO_OBO_AGENT_SECRET=${AGENT_SECRET}
PFO_OBO_AGENT_DOOR=${base}/agent/mcp
PFO_OBO_GATEWAY_DOOR=${base}/gw/mcp
`;
const cfg = () => oboConfig(settings());
// Original subject/exchanged/actor values, passwords and client secrets never appear.
const noSecrets = (run) => {
  const text = JSON.stringify(run);
  for (const s of [PASSWORD, AGENT_SECRET, SIGNIN_SECRET]) assert.ok(!text.includes(s), "a secret leaked into the run");
};

test("settings: not configured says what to set; a complete file is ok", () => {
  const empty = oboConfig("");
  assert.equal(empty.ok, false);
  assert.match(empty.problem, /PFO_OBO_ISSUER/);
  assert.equal(cfg().ok, true);
  assert.deepEqual(publicView(cfg()).shapes, { agent: true, gateway: true, actor: true });
  const onlyAgent = publicView(oboConfig(settings().replace(/PFO_OBO_GATEWAY_DOOR=.*\n/, "")));
  assert.deepEqual(onlyAgent.shapes, { agent: true, gateway: false, actor: false });
});

test("settings: refuses a non-loopback http issuer, a door that does not end in /mcp, and a bad target", () => {
  assert.match(oboConfig(settings().replace(base, "http://pf.example")).problem, /https/);
  assert.match(oboConfig(settings().replace("/agent/mcp", "/agent/mc")).problem, /must end in \/mcp/);
  assert.match(oboConfig(settings() + "PFO_OBO_AGENT_TARGET=nonsense\n").problem, /audience or resource/);
});

test("settings: the environment overrides the file, and unrelated keys are ignored", () => {
  const s = parseSettings("PFO_USER_NAME=a\nOTHER=1\n", { PFO_USER_NAME: "b", NOTPFO: "x" });
  assert.deepEqual(s, { PFO_USER_NAME: "b" });
});

test("the page's view of the config carries no secret", () => {
  const v = JSON.stringify(publicView(cfg()));
  for (const s of [PASSWORD, AGENT_SECRET, SIGNIN_SECRET]) assert.ok(!v.includes(s));
});

test("agent-side run: sign in, exchange with audience, door lists tools, a made-up token is refused", async () => {
  const run = await runReal(cfg(), { shape: "agent", refusal: true });
  assert.equal(run.ok, true);
  assert.deepEqual(run.frames.map((f) => f.id), ["signin", "exchange", "door", "refused"]);
  assert.deepEqual(run.frames.map((f) => f.state), ["ok", "ok", "ok", "refused"]);
  assert.ok(lastExchange.audience && !lastExchange.resource, "the agent door is asked with audience");
  assert.equal(lastExchange.subject_token_type, "urn:ietf:params:oauth:token-type:id_token");
  assert.equal(lastExchange.actor_token, undefined);
  const ex = run.frames[1];
  assert.equal(ex.token, undefined);
  assert.equal(ex.response.status, 200);
  assert.deepEqual(run.frames[2].response.tools, ["ListTool", "SearchTool", "CountTool"]);
  assert.match(run.frames[2].inferred, /inferred/);
  const ref = run.frames[3].response;
  assert.equal(ref.status, 401);
  assert.equal(ref.challenge.present, true);
  assert.match(ref.challenge.params.resource_metadata, /oauth-protected-resource/);
  noSecrets(run);
});

test("the exchange frame keeps credential names but hides the original token and decode", async () => {
  const run = await runReal(cfg(), { shape: "agent" });
  const params = Object.fromEntries(run.frames[1].request.params.map((p) => [p.name, p.value]));
  assert.equal(params.subject_token, "[hidden]");
  assert.equal(params.actor_token, "not sent");
  assert.match(params["client authentication"], /client_secret_basic as agent-client/);
  assert.equal(run.frames.find((f) => f.id === "signin").request.params.find((p) => p.name === "password").value, "<not shown>");
  assert.equal(run.frames.every((f) => f.token === undefined), true);
});

test("gateway run: exchange with resource, door, whoami shows the backend's actor chain", async () => {
  const run = await runReal(cfg(), { shape: "gateway", refusal: true });
  assert.equal(run.ok, true);
  assert.deepEqual(run.frames.map((f) => f.id), ["signin", "exchange", "door", "whoami", "refused"]);
  assert.ok(lastExchange.resource && !lastExchange.audience, "the gateway door is asked with resource");
  const w = run.frames[3];
  assert.equal(w.state, "ok");
  assert.deepEqual(w.backend.actor, { sub: "privilege-gw-obo", act: { sub: "agent-client" } });
  assert.ok(!(w.spec || []).some((s) => /X-Actor-Token/.test(s.note)), "the existing gateway-only run sent no actor header");
  assert.equal(run.frames[2].request.params.length, 2);
  assert.equal(w.backend.subject, "stub-user");
  assert.equal(w.backend.claims, undefined, "only the named fields are copied");
  noSecrets(run);
});

test("two-token actor run: one exchange without an actor, a client-credentials actor grant, then both headers on tools/list and whoami", async () => {
  const run = await runReal(cfg(), { shape: "actor" });
  assert.equal(run.ok, true);
  assert.deepEqual(run.frames.map((f) => f.id), ["signin", "exchange", "actor-grant", "door", "whoami"]);
  assert.deepEqual(run.frames.map((f) => f.state), ["ok", "ok", "ok", "ok", "ok"]);
  assert.equal(lastExchange.actor_token, undefined);
  assert.equal(actorGrantPosts.length, 1);
  assert.deepEqual(actorGrantPosts[0], { grant_type: "client_credentials", resource: `${base}/gw/mcp`, scope: "mcp" });
  assert.equal(actorToolsPosts.length, 1);
  assert.equal(actorWhoamiPosts.length, 1);
  const subject = actorToolsPosts[0].authorization;
  const actor = actorToolsPosts[0].actor;
  assert.notEqual(actor, subject);
  assert.equal(actorGrantPosts[0].resource, `${base}/gw/mcp`);
  for (const posted of [actorToolsPosts[0], actorWhoamiPosts[0]]) {
    assert.equal(posted.authorization, subject);
    assert.equal(posted.actor, actor);
    assert.equal(posted.actorType, "urn:ietf:params:oauth:token-type:access_token");
  }
  const grant = run.frames[2];
  assert.equal(grant.isActor, true);
  assert.equal(grant.request.method, "POST");
  assert.equal(grant.request.url, `${base}/as/token.oauth2`);
  assert.deepEqual(Object.fromEntries(grant.request.params.map((p) => [p.name, p.value])), {
    grant_type: "client_credentials",
    resource: `${base}/gw/mcp`,
    scope: "mcp",
    "client authentication": "client_secret_basic as agent-client"
  });
  assert.equal(grant.token, undefined);
  assert.equal(run.frames[1].token, undefined);
  assert.equal(grant.note, "The actor is the agent's own client-credentials token; PingFederate validates it during the gateway's exchange, not the gateway. This is not a SPIRE workload identity.");
  assert.equal(run.frames[3].request.params.find((p) => p.name === "Authorization").value, "Bearer [hidden]");
  assert.equal(run.frames[3].request.params.find((p) => p.name === "X-Actor-Token").value, "Bearer [hidden]");
  assert.equal(run.frames[3].request.params.find((p) => p.name === "X-Actor-Token-Type").value, "urn:ietf:params:oauth:token-type:access_token");
  assert.equal(run.frames[3].request.params.find((p) => p.name === "body").value, '{"jsonrpc":"2.0","id":1,"method":"tools/list"}');
  assert.equal(run.frames[4].request.params.find((p) => p.name === "body").value, '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"whoami","arguments":{}}}');
  const evidence = buildRealEvidence(run);
  const doorHeader = evidence.find((hop) => hop.n === 4).request.headers;
  assert.equal(doorHeader.Authorization, "Bearer [hidden]");
  assert.equal(doorHeader["X-Actor-Token"], "Bearer [hidden]");
  assert.equal(doorHeader["X-Actor-Token-Type"], "urn:ietf:params:oauth:token-type:access_token");
  assert.notEqual(doorHeader.Authorization, subject, "the network still uses the original while Evidence hides it");
  assert.notEqual(doorHeader["X-Actor-Token"], actor);
  assert.deepEqual(run.frames[4].backend.actor, { sub: "agent-client", act: { sub: "agent-client" } });
  assert.equal(run.frames[1].note.includes("without an actor_token"), true);
  const events = observeRealRun({ run });
  assert.deepEqual(events.map((event) => [event.layer, event.check, event.outcome]), [
    ["person", "sign-in", "info"],
    ["agent", "exchange", "allowed"],
    ["agent", "actor-grant", "info"],
    ["gateway", "door", "allowed"],
    ["resource", "backend-report", "allowed"]
  ]);
  noSecrets(run);
});

test("two-token actor run with the garbage control: gateway 502 is the refusal, the backend is not called for that control", async () => {
  const run = await runReal(cfg(), { shape: "actor", refusal: true });
  assert.equal(run.ok, true);
  assert.equal(run.frames.at(-1).controlCompleted, true);
  assert.equal(buildRealEvidence(run).at(-1).fact, "control completed");
  assert.deepEqual(run.frames.map((f) => f.id), ["signin", "exchange", "actor-grant", "door", "whoami", "refused"]);
  assert.deepEqual(run.frames.map((f) => f.state), ["ok", "ok", "ok", "ok", "ok", "refused"]);
  const refusalFrame = run.frames.at(-1);
  assert.equal(refusalFrame.response.status, 502);
  assert.equal(refusalFrame.response.error, null, "the exact body stays internal; its Boolean outcome is public");
  assert.equal(refusalFrame.request.params.find((p) => p.name === "Authorization").value, "Bearer [hidden]");
  assert.equal(refusalFrame.request.params.find((p) => p.name === "X-Actor-Token").value, "<made-up credential>");
  assert.equal(refusalFrame.request.params.find((p) => p.name === "X-Actor-Token-Type").value, "urn:ietf:params:oauth:token-type:access_token");
  assert.equal(actorWhoamiPosts.length, 1, "only the valid actor call reaches whoami");
  assert.equal(actorGrantPosts[0].resource, `${base}/gw/mcp`);
  noSecrets(run);
});

test("a 401 or 403 during the actor control reports its actual refusal, not a PingFederate actor-exchange 502", async () => {
  for (const status of [401, 403]) {
    resetKnobs();
    knob.actorControlStatus = status;
    const run = await runReal(cfg(), { shape: "actor", refusal: true });
    assert.equal(run.ok, false, "a direct gateway refusal is not the completed actor exchange CONTROL");
    assert.deepEqual(run.frames.map((f) => f.state), ["ok", "ok", "ok", "ok", "ok", "refused"]);
    const control = run.frames.at(-1);
    assert.equal(control.controlCompleted, false);
    const evidence = buildRealEvidence(run).at(-1);
    assert.equal(evidence.verdict, "deny");
    assert.notEqual(evidence.fact, "control completed");
    assert.doesNotMatch(evidence.title, /refused during|whoami not called/);
    assert.match(evidence.title, /unexpected refusal/);
    assert.match(evidence.note, /not the expected PingFederate actor-exchange HTTP 502/);
    const controlRow = observeRealRun({ run }).find((event) => event.check === "control");
    assert.equal(controlRow.outcome, "refused");
    assert.equal(controlRow.detail.status, status);
    assert.equal(controlRow.detail.control, true);
    assert.doesNotMatch(controlRow.message, /expected exchange CONTROL completed/);
    assert.equal(control.response.status, status);
    assert.equal(control.state, "refused");
    assert.equal(control.summary, `Refused: HTTP ${status}. This direct gateway refusal is not the expected PingFederate actor-exchange HTTP 502.`);
    assert.equal(actorWhoamiPosts.length, 1);
  }
});

test("any other actor-control 502 stays an error, not the live-shaped expected refusal", async () => {
  knob.actorControlStatus = 502;
  const run = await runReal(cfg(), { shape: "actor", refusal: true });
  assert.equal(run.ok, false);
  const control = run.frames.at(-1);
  assert.equal(control.state, "error");
  assert.equal(control.summary, "Expected a refusal but the door answered 502. The response body is withheld.");
  assert.equal(control.response.error, null);
  assert.doesNotMatch(control.summary, /forbidden|boom/);
});

test("a failed actor grant stops the run and never sends either actor header", async () => {
  knob.actorGrantFail = true;
  const beforeDoor = hits["/gw/mcp"];
  const run = await runReal(cfg(), { shape: "actor", refusal: true });
  assert.equal(run.ok, false);
  assert.deepEqual(run.frames.map((f) => f.id), ["signin", "exchange", "actor-grant", "door", "whoami", "refused"]);
  assert.deepEqual(run.frames.map((f) => f.state), ["ok", "ok", "error", "skipped", "skipped", "skipped"]);
  assert.equal(run.frames[2].response.error, "invalid_client");
  assert.equal(hits["/gw/mcp"], beforeDoor);
  assert.equal(actorToolsPosts.length, 0);
  assert.equal(actorWhoamiPosts.length, 0);
});

test("non-string ID, exchanged and actor tokens are issuer errors, never Bearer [object Object] calls", async () => {
  for (const [shape, setup, failedFrame, remaining] of [
    ["agent", () => { knob.opaqueSubject = "non-string"; }, "signin", ["exchange", "door", "refused"]],
    ["agent", () => { knob.exchangeEchoNonString = true; }, "exchange", ["door", "refused"]],
    ["actor", () => { knob.actorGrantNonString = true; }, "actor-grant", ["door", "whoami", "refused"]],
  ]) {
    resetKnobs(); setup();
    const beforeDoor = hits[`${shape === "actor" ? "/gw" : "/agent"}/mcp`];
    const run = await runReal(cfg(), { shape, refusal: true });
    assert.equal(run.ok, false);
    const failed = run.frames.find((frame) => frame.id === failedFrame);
    assert.equal(failed.state, "error");
    assert.match(failed.summary, /call failed/, "upstream error text is withheld because it can reflect credentials");
    assert.equal(failed.token, undefined);
    assert.equal(run.frames.filter((frame) => remaining.includes(frame.id)).every((frame) => frame.state === "skipped"), true);
    assert.equal(hits[`${shape === "actor" ? "/gw" : "/agent"}/mcp`], beforeDoor);
    assert.equal(JSON.stringify(run).includes("[object Object]"), false);
    noSecrets(run);
  }
});

test("an empty actor issuance response is a checked error, not a Bearer undefined gateway call", async () => {
  knob.actorGrantEmpty = true;
  const beforeDoor = hits["/gw/mcp"];
  const run = await runReal(cfg(), { shape: "actor" });
  assert.equal(run.ok, false);
  assert.equal(run.frames[2].state, "error");
  assert.match(run.frames[2].summary, /access_token/);
  assert.equal(hits["/gw/mcp"], beforeDoor);
});

test("What changed compares sub with the subject and client_id with the actor", async () => {
  const { diffTokenClaims } = await import("../server/src/tokenClaimComparison.js");
  const comparison = diffTokenClaims({
    subject: { sub: "person", client_id: "subject-client", act: { sub: "original-actor" } },
    actor: { sub: "agent", client_id: "agent-client" },
    backend: { sub: "person", clientId: "agent-client", actor: { sub: "original-actor" } },
    shape: "actor",
  });
  const rows = Object.fromEntries(comparison.rows.map((row) => [row.name, row]));
  assert.equal(rows.sub.status, "Unchanged");
  assert.equal(rows.sub.incoming.subject, "person");
  assert.equal(rows.sub.incoming.actor, "agent", "the actor value stays visible without replacing the subject comparison");
  assert.equal(rows.sub.outgoing, "person");
  assert.equal(rows.client_id.status, "Unchanged");
  assert.equal(rows.client_id.incoming.subject, "subject-client");
  assert.equal(rows.client_id.incoming.actor, "agent-client");
  assert.equal(rows.client_id.outgoing, "agent-client");
  assert.equal(rows.act.status, "Unchanged");
  assert.deepEqual(rows.act.incoming.subject, { sub: "original-actor" });
  assert.equal(rows.act.incoming.actor, "not present in the token the lab sent");
});

test("What changed compares only named claim values and never guesses missing backend claims", async () => {
  const { diffTokenClaims } = await import("../server/src/tokenClaimComparison.js");
  const original = { sub: "person", aud: "gateway", scope: "mcp old:read", iss: "https://issuer.example", client_id: "agent", act: { sub: "old-actor" }, exp: 1234, header: "never-publish" };
  const backend = { sub: "person", aud: "backend", scope: "mcp old:read", iss: "https://issuer.example", client_id: "agent" };
  const diff = diffTokenClaims({ subject: original, backend, shape: "gateway" });
  assert.deepEqual(diff.rows.map((row) => [row.name, row.status]), [["sub", "Unchanged"], ["aud", "Changed"], ["scope", "Unchanged"], ["iss", "Unchanged"], ["client_id", "Unchanged"], ["act", "Not reported"]]);
  assert.equal(diff.rows[1].incoming.subject, "gateway");
  assert.equal(diff.rows[1].outgoing, "backend");
  assert.equal(diff.rows[5].outgoing, "not reported by the backend");
  assert.deepEqual(diff.omitted, ["exp", "iat", "jti"]);
  const notReported = diffTokenClaims({ subject: original, backend: { sub: "person" } }).rows.find((row) => row.name === "aud");
  assert.equal(notReported.status, "Not reported");
  assert.equal(notReported.outgoing, "not reported by the backend");
  const added = diffTokenClaims({ subject: { sub: "person" }, backend: { sub: "person", scope: "mcp" } }).rows.find((row) => row.name === "scope");
  assert.equal(added.status, "Added");
  assert.equal(added.incoming.subject, "not present in the token the lab sent");
  const actor = diffTokenClaims({ subject: { sub: "person" }, actor: { sub: "agent", scope: "mcp" }, backend: { sub: "person", actor: { sub: "agent" } }, shape: "actor" });
  assert.deepEqual(actor.rows.map((row) => [row.name, row.status]), [["sub", "Unchanged"], ["aud", "Not reported"], ["scope", "Not reported"], ["iss", "Not reported"], ["client_id", "Not reported"], ["act", "Added"]]);
  const actorScope = diffTokenClaims({ subject: { sub: "person" }, actor: { sub: "agent", scope: "mcp" }, backend: { actor: { sub: "agent" }, scope: "mcp" }, shape: "actor" });
  assert.equal(actorScope.rows.find((row) => row.name === "scope").status, "Added");
  assert.equal(actorScope.rows.find((row) => row.name === "scope").incoming.actor, "mcp");
  assert.equal(actor.rows.find((row) => row.name === "act").status, "Added");
  assert.equal(actor.rows.find((row) => row.name === "act").incoming.actor, "not present in the token the lab sent");
  assert.equal(actor.rows.find((row) => row.name === "act").outgoing.sub, "agent");
  const existingAct = diffTokenClaims({ subject: { act: { sub: "old-actor" } }, backend: { act: { sub: "old-actor" } }, shape: "gateway" }).rows.find((row) => row.name === "act");
  assert.equal(existingAct.status, "Unchanged");
  const changedAct = diffTokenClaims({ subject: { act: { sub: "old-actor" } }, backend: { act: { sub: "new-actor" } }, shape: "gateway" }).rows.find((row) => row.name === "act");
  assert.equal(changedAct.status, "Changed");
  assert.equal(diffTokenClaims({ shape: "agent" }), null);
  assert.equal(diffTokenClaims({ subject: null, backend, shape: "gateway" }), null, "an undecodable original is unknown, not a token without claims");
  assert.equal(diffTokenClaims({ subject: original, actor: null, backend, shape: "actor" }), null, "an undecodable actor cannot support a two-token comparison");
  for (const invalid of [undefined, [], "opaque", 0, false]) {
    assert.equal(diffTokenClaims({ subject: invalid, backend, shape: "gateway" }), null, "only a decoded JSON object can be a compared original");
    assert.equal(diffTokenClaims({ subject: original, actor: invalid, backend, shape: "actor" }), null, "only a decoded JSON object can be a compared actor");
  }
  assert.doesNotMatch(JSON.stringify({ original, backend, diff }), /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/);
  assert.equal(JSON.stringify(diff).includes("never-publish"), false);
  assert.match(JSON.stringify(diff), /not reported by the backend|Unchanged/);
});

test("a mapped original claim that repeats a credential withholds the comparison instead of reflecting it", async () => {
  knob.opaqueSubject = jwt({ iss: base, sub: "stub-user" });
  // The exchanged access token's scope is the separately issued original subject.
  knob.exchangedToken = jwt({ iss: base, sub: "stub-user", scope: knob.opaqueSubject });
  knob.actorOpaqueToken = jwt({ iss: base, sub: "agent-client", scope: "mcp" });
  knob.backendPayload = { subject: "backend-person", audience: "backend-aud", actor: { sub: "backend-agent" } };
  const { runToJson } = await import("../web/src/agent-run/runFile.js");
  const run = await runReal(cfg(), { shape: "actor" });
  assert.equal(run.frames.find((frame) => frame.id === "whoami").state, "ok");
  assert.equal(run.tokenClaimComparison, undefined);
  const saved = runToJson({ hops: buildRealEvidence(run) });
  const record = await buildRunRecord({ run: { ...run, events: observeRealRun({ run }) }, readers: [] });
  for (const value of [...minted, knob.opaqueSubject, knob.actorOpaqueToken]) {
    for (const publicValue of [run, buildRealEvidence(run), saved, record]) assert.equal(JSON.stringify(publicValue).includes(value), false);
  }
});

test("all three Real HTTP responses hide every original token and decoded token across Evidence, Save run and observability", async () => {
  const { runToJson } = await import("../web/src/agent-run/runFile.js");
  await withApi(settings(), async (j) => {
    assert.equal((await j("/api/mode", { source: "real" })).status, 200);
    for (const shape of ["agent", "gateway", "actor"]) {
      resetKnobs();
      const res = await j("/api/real/obo/run", { shape, refusal: true });
      assert.equal(res.status, 200, shape);
      assert.equal(res.body.ok, true, shape);
      const hops = buildRealEvidence(res.body);
      const events = observeRealRun({ run: res.body });
      const record = await buildRunRecord({ run: { ...res.body, events }, readers: [] });
      for (const [channel, projected] of [["API", res.body], ["Evidence", hops], ["Save run", runToJson({ hops })], ["observability", record]]) {
        const json = JSON.stringify(projected);
        assert.doesNotMatch(json, /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, `${shape}: ${channel} contains a JWT`);
        assert.doesNotMatch(json, /Bearer [A-Za-z0-9._-]{30,}/, `${shape}: ${channel} contains a bearer token`);
      }
      const sentCredentials = [...minted, ...actorToolsPosts.map((call) => call.actor.replace(/^Bearer /, ""))];
      assert.ok(sentCredentials.length >= (shape === "actor" ? 3 : 2), `the stub actually issued the expected credentials for ${shape}`);
      for (const credential of sentCredentials) {
        assert.doesNotMatch(JSON.stringify(res.body), new RegExp(credential.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `${shape}: original in API`);
        assert.doesNotMatch(JSON.stringify(hops), new RegExp(credential.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `${shape}: original in Evidence`);
        assert.doesNotMatch(JSON.stringify(record), new RegExp(credential.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `${shape}: original in observability`);
      }
      for (const frame of res.body.frames) {
        assert.equal(frame.token, undefined, `${shape}: no issued raw or decoded original reaches frame ${frame.id}`);
        for (const param of frame.request?.params || []) {
          if (["Authorization", "X-Actor-Token"].includes(param.name)) assert.equal(param.value, frame.id === "refused" && (param.name === "X-Actor-Token" || shape !== "actor") ? "<made-up credential>" : "Bearer [hidden]", `${shape}: ${frame.id} ${param.name}`);
          if (param.name === "subject_token") assert.equal(param.value, "[hidden]");
        }
      }
      if (shape === "agent") assert.equal(hops.some((hop) => hop.tokenView?.role === "New token"), false);
      else {
        const cards = hops.filter((hop) => hop.tokenView?.role === "New token");
        assert.equal(cards.length, 1);
        assert.equal(cards[0].title, "New token (backend claims only)");
        assert.deepEqual(cards[0].response.body.claims, { sub: "stub-user", act: { sub: shape === "actor" ? "agent-client" : "privilege-gw-obo", act: { sub: "agent-client" } }, aud: "backend-aud", scope: "mcp whoami:read", iss: base, client_id: "agent-client" });
        const comparison = cards[0].response.body.tokenClaimComparison;
        assert.equal(comparison.title, "What changed");
        assert.equal(comparison.rows.find((row) => row.name === "aud").status, "Changed");
        assert.equal(comparison.rows.find((row) => row.name === "aud").incoming.subject, `${base}/gw/mcp`);
        assert.equal(comparison.rows.find((row) => row.name === "act").incoming.actor, shape === "actor" ? "not present in the token the lab sent" : undefined);
        assert.equal(comparison.rows.some((row) => row.status === "Removed"), false);
        assert.equal(comparison.omitted.join(", "), "exp, iat, jti");
      }
    }
    assert.equal((await j("/api/mode", { source: "mock" })).status, 200);
  });
});

test("malformed compared JWTs withhold the comparison while retaining backend claims", async () => {
  const malformed = [`${b64({ alg: "none" })}.${b64({ sub: "stub-user" })}`, `not-json.${b64({ sub: "stub-user" })}.sig`, `${b64({ alg: "none" })}.${b64({ sub: "stub-user" })}.sig.extra`, `${b64([])}.${b64({ sub: "stub-user" })}.sig`];
  for (const which of ["access", "actor"]) {
    for (const value of malformed) {
      if (which === "access") knob.exchangedToken = value;
      else knob.actorOpaqueToken = value;
      const run = await runReal(cfg(), { shape: "actor" });
      assert.equal(run.frames.find((frame) => frame.id === "whoami").state, "ok");
      assert.equal(run.tokenClaimComparison, undefined, `${which}: invalid compact token cannot support a comparison`);
      const card = buildRealEvidence(run).find((hop) => hop.tokenView?.role === "New token");
      assert.equal(card.response.body.claims.sub, "stub-user");
      assert.equal(card.response.body.tokenClaimComparison, undefined);
      for (const projected of [run, card]) assert.equal(JSON.stringify(projected).includes(value), false);
      resetKnobs();
    }
  }
});

test("opaque original subject, access and actor values never reach any Real public projection", async () => {
  knob.opaqueSubject = "synthetic-original-subject-value";
  const run = await runReal(cfg(), { shape: "actor", refusal: true });
  const { runToJson } = await import("../web/src/agent-run/runFile.js");
  const hops = buildRealEvidence(run);
  const record = await buildRunRecord({ run: { ...run, events: observeRealRun({ run }) }, readers: [] });
  for (const projected of [run, hops, runToJson({ hops }), record]) assert.equal(JSON.stringify(projected).includes(knob.opaqueSubject), false);
  assert.equal(run.frames.some((frame) => frame.token), false);
});

test("an opaque compared access or actor original makes the comparison unavailable without hiding backend claims", async () => {
  const { runToJson } = await import("../web/src/agent-run/runFile.js");
  for (const [which, value] of [["access", "synthetic-original-access-value"], ["actor", "synthetic-original-actor-value"]]) {
    if (which === "access") knob.exchangedToken = value;
    if (which === "actor") knob.actorOpaqueToken = value;
    const run = await runReal(cfg(), { shape: "actor", refusal: true });
    assert.equal(run.frames.find((frame) => frame.id === "whoami").state, "ok");
    assert.equal(run.tokenClaimComparison, undefined, `${which}: unknown original claims cannot imply Added`);
    const hops = buildRealEvidence(run);
    const card = hops.find((hop) => hop.tokenView?.role === "New token");
    assert.equal(card.response.body.claims.sub, "stub-user");
    assert.equal(card.response.body.tokenClaimComparison, undefined, `${which}: Evidence also withholds the comparison`);
    const saved = runToJson({ hops });
    const record = await buildRunRecord({ run: { ...run, events: observeRealRun({ run }) }, readers: [] });
    for (const projected of [run, hops, saved, record]) {
      assert.equal(JSON.stringify(projected).includes(value), false);
      assert.equal(JSON.stringify(projected).includes("tokenClaimComparison"), false);
    }
    assert.equal(run.frames.some((frame) => frame.token), false);
    resetKnobs();
  }
});

test("the Real API accepts the actor shape and returns the complete stubbed two-token run", async () => {
  await withApi(settings(), async (j) => {
    assert.equal((await j("/api/mode", { source: "real" })).status, 200);
    const res = await j("/api/real/obo/run", { shape: "actor" });
    assert.equal(res.status, 200);
    const body = res.body;
    assert.equal(body.ok, true);
    assert.equal(body.frames[2].id, "actor-grant");
    assert.equal(body.frames[4].id, "whoami");
    assert.equal(actorGrantPosts[0].resource, `${base}/gw/mcp`);
    assert.match(actorToolsPosts[0].actor, /^Bearer eyJ/);
    assert.equal(body.frames.every((frame) => frame.token === undefined), true);
    assert.notEqual(actorToolsPosts[0].authorization, actorToolsPosts[0].actor, "two different credentials still reach the stub");
    assert.equal(actorWhoamiPosts.length, 1);
    assert.equal((await j("/api/mode", { source: "mock" })).status, 200);
  });
});

test("a wrong password stops the run, skips the rest and never echoes the password", async () => {
  const bad = oboConfig(settings().replace(PASSWORD, "wrong-password-9"));
  const run = await runReal(bad, { shape: "agent", refusal: true });
  assert.equal(run.ok, false);
  assert.equal(run.frames[0].state, "error");
  assert.deepEqual(run.frames.slice(1).map((f) => f.state), ["skipped", "skipped", "skipped"]);
  assert.ok(!JSON.stringify(run).includes("wrong-password-9"));
});

test("a shape whose door is not configured is refused 409; an unknown shape 400", async () => {
  const onlyAgent = oboConfig(settings().replace(/PFO_OBO_GATEWAY_DOOR=.*\n/, ""));
  await assert.rejects(runReal(onlyAgent, { shape: "gateway" }), (e) => e.status === 409);
  await assert.rejects(runReal(onlyAgent, { shape: "actor" }), (e) => e.status === 409 && /PFO_OBO_GATEWAY_DOOR/.test(e.message));
  await assert.rejects(runReal(cfg(), { shape: "other" }), (e) => e.status === 400);
  await assert.rejects(runReal(oboConfig(""), { shape: "agent" }), (e) => e.status === 409);
});

test("Real responses hide original raw tokens and decodes, and the made-up control and secrets", async () => {
  const run = await runReal(cfg(), { shape: "agent", refusal: true });
  assert.equal(JSON.stringify(run).includes(MADE_UP_TOKEN), false);
  assert.equal(run.frames.every((f) => f.token === undefined), true);
  assert.equal(run.frames[2].request.params.find((p) => p.name === "Authorization").value, "Bearer [hidden]");
  assert.match(run.frames[0].summary, /stay server-side/);
  noSecrets(run);
});

test("opaque issued tokens are hidden and never gain invented decoded claims", async () => {
  knob.opaqueSubject = "opaque-subject-issued-by-pingfederate";
  const run = await runReal(cfg(), { shape: "agent" });
  assert.equal(run.frames.every((f) => f.token === undefined), true);
  assert.equal(run.frames[1].request.params.find((p) => p.name === "subject_token").value, "[hidden]");
  assert.equal(JSON.stringify(run).includes(knob.opaqueSubject), false);
  noSecrets(run);
});

test("an unlabelled opaque subject reflected by a later exchange error never reaches raw runs, Evidence, Save run or observability", async () => {
  const opaque = "synthetic-opaque-subject-that-has-no-token-shape";
  knob.opaqueSubject = opaque;
  knob.exchangeEchoOpaque = opaque;
  let run;
  await withApi(settings(), async (j) => {
    assert.equal((await j("/api/mode", { source: "real" })).status, 200);
    const response = await j("/api/real/obo/run", { shape: "agent" });
    assert.equal(response.status, 200);
    run = response.body;
    assert.equal(response.body.frames[0].token, undefined, "the sign-in response never publishes its original credential");
    assert.equal(response.body.frames[1].summary.includes(opaque), false, "the exchange error does not reflect it");
    assert.equal((await j("/api/mode", { source: "mock" })).status, 200);
  });
  const hops = buildRealEvidence(run);
  const { runToJson } = await import("../web/src/agent-run/runFile.js");
  const saved = runToJson({ hops });
  const record = await buildRunRecord({ run: { ...run, events: observeRealRun({ run }) }, readers: [] });
  assert.equal(run.frames[0].token, undefined);
  assert.equal(run.frames[1].request.params.find((p) => p.name === "subject_token").value, "[hidden]");
  // Token-free Evidence, Save run, observability and upstream error text all
  // preserve the same reflection boundary.
  for (const channel of [record, run.frames[1].summary, ...observeRealRun({ run }).map((row) => row.message)]) assert.equal(JSON.stringify(channel).includes(opaque), false);
  assert.equal(saved.includes(opaque), false, "Save run never includes an original token");
  assert.match(run.frames[1].summary, /upstream error text is withheld/);
  assert.equal(hops.some((hop) => hop.response.body?.backend), false, "no backend claims exist to reflect the failed exchange");
});

test("single-character opaque credentials cannot corrupt the exact actor CONTROL or its cross-channel verdict", async () => {
  knob.opaqueSubject = "a";
  knob.actorOpaqueToken = "a";
  const run = await runReal(cfg(), { shape: "actor", refusal: true });
  assert.equal(run.ok, true);
  const control = run.frames.at(-1);
  assert.equal(control.controlCompleted, true);
  assert.equal(control.state, "refused");
  assert.equal(control.response.status, 502);
  assert.equal(actorToolsPosts[0].actor, "Bearer a", "the opaque single-character actor was genuinely issued and sent");
  assert.equal(lastExchange.subject_token, "a", "the original subject reaching the exchange is one-character and opaque");
  assert.equal(actorWhoamiPosts[0].actor, "Bearer a");
  const evidence = buildRealEvidence(run).at(-1);
  assert.equal(evidence.verdict, "ok");
  assert.equal(evidence.fact, "control completed");
  const decision = observeRealRun({ run }).find((row) => row.check === "control");
  assert.equal(decision.outcome, "refused", "the observed 502 remains a refusal, not an allowed gateway call");
  assert.equal(decision.detail.controlCompleted, true);
  assert.match(decision.message, /expected control completed/);
  assert.equal(run.frames[4].state, "ok", "ordinary short credentials do not hide legitimate backend claims");
  assert.equal(run.frames.at(-1).summary.includes("gateway's exchange"), true, "metadata prose is not character-scrubbed");
});

test("arbitrary upstream text never echoes a token in lowercase percent or form encoding", async () => {
  for (const opaque of ["/", " ", "a"]) {
    resetKnobs();
    knob.opaqueSubject = opaque;
    const encoded = encodeURIComponent(opaque);
    const form = new URLSearchParams({ value: opaque }).toString().slice(6);
    knob.exchangeReflection = `Rejected ${opaque}; lowercase=${encoded.toLowerCase()}; form=${form}`;
    const run = await runReal(cfg(), { shape: "agent" });
    assert.equal(run.ok, false);
    const safe = run;
    assert.equal(safe.frames[1].summary, "The PingFederate exchange refused (HTTP 400): invalid_request (the upstream error text is withheld).");
    assert.equal(safe.frames[1].response.error, "invalid_request");
    for (const projected of [safe, buildRealEvidence(run), observeRealRun({ run }), await buildRunRecord({ run: { ...run, events: observeRealRun({ run }) }, readers: [] })]) {
      const json = JSON.stringify(projected);
      assert.equal(json.includes(opaque === " " ? "form=+" : `form=${form}`), false);
      assert.equal(json.toLowerCase().includes(`lowercase=${encoded.toLowerCase()}`), false);
    }
  }
});

test("a structured backend claim reflecting lowercase or form-encoded originals is withheld", async () => {
  knob.opaqueSubject = "synthetic/opaque original";
  knob.backendCredentialReflection = true;
  const run = await runReal(cfg(), { shape: "gateway" });
  assert.equal(run.frames[3].state, "error");
  assert.equal(run.frames[3].backend, undefined);
  assert.match(run.frames[3].summary, /claims were withheld/);
  assert.equal(buildRealEvidence(run).some((hop) => hop.tokenView?.role === "New token"), false);
});

test("JSON-escaped credentials reflected by backend claims are withheld from raw, Evidence, saved run and observability", async () => {
  const { runToJson } = await import("../web/src/agent-run/runFile.js");
  for (const credential of ["synthetic\\opaque\\credential", 'synthetic"opaque"credential']) {
    resetKnobs();
    knob.opaqueSubject = credential;
    knob.backendCredentialValue = credential;
    const run = await runReal(cfg(), { shape: "gateway", refusal: true });
    assert.ok(run.frames[2].state === "ok", "the real door call completed before backend reflection");
    assert.equal(run.frames[3].state, "error");
    assert.equal(run.frames[3].backend, undefined);
    assert.match(run.frames[3].summary, /claims were withheld/);
    const hops = buildRealEvidence(run);
    assert.equal(hops.some((hop) => hop.tokenView?.role === "New token"), false);
    const saved = runToJson({ hops });
    const events = observeRealRun({ run });
    const record = await buildRunRecord({ run: { ...run, events }, readers: [] });
    for (const channel of [JSON.stringify(hops), saved, JSON.stringify(record)]) {
      assert.equal(channel.toLowerCase().includes(encodeURIComponent(credential).toLowerCase()), false);
    }
    assert.equal(saved.includes(JSON.stringify(credential).slice(1, -1)), false, "Save run hides escaped opaque originals too");
    assert.equal(JSON.stringify(record).includes(credential), false);
    for (const frame of run.frames.slice(2)) assert.equal(JSON.stringify(frame).includes(credential), false);
    assert.equal(run.frames[0].token, undefined);
    assert.equal(run.frames[1].request.params.find((p) => p.name === "subject_token").value, "[hidden]");
  }
});

test("a credential reflected in a metadata URL is withheld from raw, Evidence, saved run and observability", async () => {
  const { runToJson } = await import("../web/src/agent-run/runFile.js");
  knob.opaqueSubject = "synthetic-subject-long";
  knob.challengeCredential = true;
  const run = await runReal(cfg(), { shape: "agent", refusal: true });
  assert.equal(run.frames.at(-1).response.challenge.present, true);
  assert.equal(run.frames.at(-1).response.challenge.params, undefined);
  const hops = buildRealEvidence(run);
  const saved = runToJson({ hops });
  const record = await buildRunRecord({ run: { ...run, events: observeRealRun({ run }) }, readers: [] });
  for (const channel of [JSON.stringify(run.frames.at(-1)), JSON.stringify(hops.at(-2)), JSON.stringify(record)]) {
    assert.equal(channel.includes(knob.opaqueSubject), false, "the made-up credential control and token-free observability do not expose the issued subject");
    assert.equal(channel.toLowerCase().includes(encodeURIComponent(knob.opaqueSubject).toLowerCase()), false);
    assert.equal(channel.includes(new URLSearchParams({ value: knob.opaqueSubject }).toString().slice(6)), false);
  }
});

test("a nested backend object key reflecting a credential is withheld before any claim serialization", async () => {
  const { runToJson } = await import("../web/src/agent-run/runFile.js");
  knob.opaqueSubject = "synthetic-subject-long";
  knob.backendCredentialKey = true;
  const run = await runReal(cfg(), { shape: "gateway", refusal: true });
  assert.equal(run.frames[2].state, "ok");
  assert.equal(run.frames[3].state, "error");
  assert.equal(run.frames[3].backend, undefined);
  const hops = buildRealEvidence(run);
  assert.equal(hops.some((hop) => hop.tokenView?.role === "New token"), false);
  const saved = runToJson({ hops });
  const record = await buildRunRecord({ run: { ...run, events: observeRealRun({ run }) }, readers: [] });
  for (const channel of [JSON.stringify(run.frames.slice(2)), JSON.stringify(hops.filter((hop) => hop.response.body?.backend)), JSON.stringify(record)]) assert.equal(channel.includes(knob.opaqueSubject), false, "reflected backend object keys are absent from public claims and observability");
  assert.equal(saved.includes('"backend"'), false, "the saved run has no hostile backend projection");
});

test("an embedded original JWT is withheld before backend claims and observability can expose it", async () => {
  const { runToJson } = await import("../web/src/agent-run/runFile.js");
  // Keep the original inside this in-process fixture; it is never response data.
  // Supply it explicitly: selecting the first minted value made this test depend
  // on whether the subject and exchange JWTs happened to serialize identically.
  const original = jwt({ iss: base, sub: "stub-user", aud: "signin-client" });
  knob.opaqueSubject = original;
  const subject = `prefix-${original}`;
  assert.match(subject, /^prefix-[^.]+\.[^.]+\.[^.]+$/);
  knob.backendPayload = { subject, audience: "backend-aud", actor: { sub: "agent-client" } };
  const run = await runReal(cfg(), { shape: "gateway", refusal: true });
  assert.equal(run.frames[3].state, "error");
  assert.equal(run.frames[3].backend, undefined);
  const hops = buildRealEvidence(run);
  const saved = runToJson({ hops });
  const record = await buildRunRecord({ run: { ...run, events: observeRealRun({ run }) }, readers: [] });
  assert.equal(run.frames.filter((frame) => frame.id === "whoami").some((frame) => frame.backend || frame.error), false, "the raw frame withholds the hostile backend payload");
  assert.equal(JSON.parse(saved).hops.some((hop) => hop.response.body?.backend || hop.tokenView?.role === "New token"), false, "Save run contains no backend reflection or inferred replacement; original issuance stays hidden");
  assert.equal(saved.includes(subject), false, "Save run contains no prefixed reflection");
  assert.equal(JSON.stringify(record).includes(original), false, "observability stays token-free");
  assert.equal(hops.filter((hop) => hop.response.body?.backend).length, 0, "Evidence withholds the entire hostile backend object");
  assert.equal(saved.includes("backend claims present"), false);
  assert.equal(hops.some((hop) => hop.tokenView?.role === "New token"), false);
});

test("a credential beyond the backend traversal budget fails closed in every projection", async () => {
  const { runToJson } = await import("../web/src/agent-run/runFile.js");
  knob.opaqueSubject = "synthetic-subject-long";
  knob.backendPayload = { ...Object.fromEntries(Array.from({ length: 600 }, (_, i) => [`ordinary-${i}`, "ordinary-value"])), subject: knob.opaqueSubject, audience: "backend-aud", actor: { sub: "agent-client" } };
  const run = await runReal(cfg(), { shape: "gateway", refusal: true });
  assert.equal(run.frames[2].state, "ok");
  assert.equal(run.frames[3].state, "error");
  assert.equal(run.frames[3].backend, undefined);
  const hops = buildRealEvidence(run);
  assert.equal(hops.some((hop) => hop.tokenView?.role === "New token"), false);
  const saved = runToJson({ hops });
  const record = await buildRunRecord({ run: { ...run, events: observeRealRun({ run }) }, readers: [] });
  for (const channel of [JSON.stringify(run.frames.slice(2)), JSON.stringify(hops.filter((hop) => hop.response.body?.backend)), JSON.stringify(record)]) assert.equal(channel.includes(knob.opaqueSubject), false, "reflected backend object keys are absent from public claims and observability");
  assert.equal(saved.includes('"backend"'), false, "the saved run has no hostile backend projection");
});

test("the actor CONTROL requires the exact 502 body, not trimmed whitespace", async () => {
  for (const body of ["backend token exchange failed", "backend token exchange failed\n\n", "backend token exchange failed\r\n", "backend token exchange failed\n "]) {
    resetKnobs();
    knob.actorControlBody = body;
    const run = await runReal(cfg(), { shape: "actor", refusal: true });
    assert.equal(run.ok, false, JSON.stringify(body));
    assert.equal(run.frames.at(-1).controlCompleted, false);
    assert.equal(run.frames.at(-1).response.error, null);
    assert.doesNotMatch(JSON.stringify(run.frames.at(-1).response), /backend token exchange failed/, "the exact check does not serialize the body it checked");
    const evidence = buildRealEvidence(run).at(-1);
    assert.equal(evidence.verdict, "error", "a 502 with an unexpected body is an error, not the observed control refusal");
    assert.notEqual(evidence.fact, "control completed");
    assert.equal(run.ok === false && run.frames.at(-1).controlCompleted === false, true, "the unexpected body leaves structured completion false");
  }
});

test("the password, client secret and echoed Basic authorization never reach the run", async () => {
  knob.exchangeEcho = true;
  const run = await runReal(cfg(), { shape: "agent" });
  assert.equal(run.frames[1].state, "error");
  assert.match(run.frames[1].summary, /upstream error text is withheld/);
  assert.equal(run.frames[1].summary.includes(Buffer.from("upstream-client:upstream-secret").toString("base64")), false, "an upstream Basic credential is hidden too");
  assert.equal(JSON.stringify(run.frames[1]).includes("Authorization:"), false, "the arbitrary challenge/description is not serialized");
  assert.deepEqual(run.frames.slice(2).map((f) => f.state), ["skipped"]);
  noSecrets(run);
});

test("a secret echoed by the door's own refusal body and challenge is withheld too", async () => {
  knob.refusalEcho = true;
  const run = await runReal(cfg(), { shape: "agent", refusal: true });
  const refusal = run.frames.at(-1);
  assert.equal(refusal.state, "refused");
  assert.equal(refusal.response.error, null);
  assert.equal(refusal.response.challenge.present, true);
  assert.doesNotMatch(JSON.stringify(refusal.response.challenge), /realm|error|Bearer\s+\S+/);
  noSecrets(run);
});

test("a refused exchange stops the run with its OAuth code and skips the door", async () => {
  knob.exchangeFail = true;
  const run = await runReal(cfg(), { shape: "gateway", refusal: true });
  assert.equal(run.ok, false);
  assert.deepEqual(run.frames.map((f) => f.state), ["ok", "error", "skipped", "skipped", "skipped"]);
  assert.match(run.frames[1].summary, /invalid_target/);
  assert.doesNotMatch(run.frames[1].summary, /audience value is invalid/);
});

test("a door that refuses the real token is shown refused, stops the run and the backend is not asked", async () => {
  knob.doorMode = "refuse-real";
  const before = hits["/gw/mcp"] || 0;
  const run = await runReal(cfg(), { shape: "gateway", refusal: true });
  assert.equal(run.frames[2].state, "refused");
  assert.equal(run.frames[2].response.status, 403);
  assert.deepEqual(run.frames.slice(3).map((f) => f.state), ["skipped", "skipped"]);
  assert.equal(run.ok, false);
  assert.equal((hits["/gw/mcp"] || 0) - before, 1, "only the one refused tools/list reached the door");
});

test("a 500 from the door is an error, not an authorization refusal", async () => {
  knob.doorMode = "500";
  const run = await runReal(cfg(), { shape: "agent" });
  assert.equal(run.frames[2].state, "error");
  assert.match(run.frames[2].summary, /not an authorization decision/);
});

test("non-conforming tool names are not copied as arbitrary response free text", async () => {
  knob.opaqueSubject = "synthetic-subject-long";
  knob.hostileToolName = true;
  const run = await runReal(cfg(), { shape: "agent" });
  assert.deepEqual(run.frames[2].response.tools, ["ValidTool"]);
  assert.equal(JSON.stringify(run.frames[2].response.tools).includes(knob.opaqueSubject), false);
});

test("a syntactically valid tool name equal to an opaque credential is withheld from every projection", async () => {
  const { runToJson } = await import("../web/src/agent-run/runFile.js");
  knob.opaqueSubject = "synthetic-subject-long";
  knob.credentialToolName = true;
  const run = await runReal(cfg(), { shape: "agent", refusal: true });
  assert.equal(run.frames[2].state, "error");
  assert.equal(run.frames[2].response.tools, undefined);
  assert.match(run.frames[2].summary, /original credential/);
  const hops = buildRealEvidence(run);
  const saved = runToJson({ hops });
  const record = await buildRunRecord({ run: { ...run, events: observeRealRun({ run }) }, readers: [] });
  for (const channel of [JSON.stringify(run.frames[2]), JSON.stringify(hops.filter((hop) => hop.request.params?.some((p) => p.name === "jsonrpc method" && p.value === "tools/list"))), JSON.stringify(record)]) {
    assert.equal(channel.includes(knob.opaqueSubject), false, "an opaque token-shaped tool name must not reach a tool reply or observability");
    assert.equal(channel.toLowerCase().includes(encodeURIComponent(knob.opaqueSubject).toLowerCase()), false);
  }
});

test("HTTP 200 that is not a tools list is not 'accepted' (JSON-RPC error, HTML page)", async () => {
  for (const mode of ["rpc-error", "html"]) {
    knob.doorMode = mode;
    const run = await runReal(cfg(), { shape: "agent" });
    assert.equal(run.frames[2].state, "error", mode);
    assert.match(run.frames[2].summary, /nothing shows the token was accepted/, mode);
    assert.equal(run.frames[2].inferred, undefined, mode);
  }
});

test("an SSE reply with a notification first still yields the reply with the matching id", async () => {
  knob.doorMode = "sse";
  const run = await runReal(cfg(), { shape: "gateway" });
  assert.equal(run.ok, true);
  assert.deepEqual(run.frames[2].response.tools, ["OnlyTool"]);
  assert.equal(run.frames[3].backend.subject, "stub-user");
});

test("a whoami reply that is not the claims object is an error", async () => {
  knob.doorMode = "whoami-true";
  const run = await runReal(cfg(), { shape: "gateway" });
  assert.equal(run.frames[3].state, "error");
});

test("sign-in client authentication: basic, post and none each reach the token endpoint as configured", async () => {
  await runReal(cfg(), { shape: "agent" });
  assert.equal(lastSignInAuth, "basic");
  await runReal(oboConfig(settings() + "PFO_OBO_SIGNIN_AUTH=post\n"), { shape: "agent" });
  assert.equal(lastSignInAuth, "post");
  const pub = oboConfig(settings().replace(/PFO_OBO_SIGNIN_SECRET=.*\n/, ""));
  assert.equal(pub.signin.auth, "none");
  await runReal(pub, { shape: "agent" });
  assert.equal(lastSignInAuth, "none");
});

test("a redirect is never followed: the target is not requested and the frame says so", async () => {
  const c = oboConfig(settings().replace("/agent/mcp", "/redirect/mcp"));
  const before = hits["/agent/mcp"] || 0;
  const run = await runReal(c, { shape: "agent" });
  assert.equal(run.frames[2].state, "error");
  assert.equal(run.frames[2].response.status, 302);
  assert.equal((hits["/agent/mcp"] || 0) - before, 0);
});

test("settings: a URL with credentials is refused; a quote ends a value only as a matching pair; export lines work", () => {
  assert.match(oboConfig(settings().replace(base, base.replace("http://", "http://user:pw@"))).problem, /credentials/);
  const s = parseSettings("PFO_A=\"quoted\"\nPFO_B='single'\nPFO_C=ends-in-quote'\nexport PFO_D=exported\nPFO_E=a b\n");
  assert.deepEqual(s, { PFO_A: "quoted", PFO_B: "single", PFO_C: "ends-in-quote'", PFO_D: "exported", PFO_E: "a b" });
});

// ---- through the API ----------------------------------------------------------------------------------------

async function withApi(envText, fn, opts = {}) {
  const dir = mkdtempSync(join(tmpdir(), "pfo-"));
  const file = join(dir, ".env");
  writeFileSync(file, envText);
  process.env.PFO_ENV_FILE = file;
  process.env.STANDALONE_ENV = "/dev/null";
  process.env.LAB_ALLOWED_HOSTS = "localhost:7812,127.0.0.1:7812";
  const app = buildServer({ runLogWrite: () => {}, runObsReaders: [], ...opts });
  const srv = await startVerified(async () => {
    const s = app.listen(0, "127.0.0.1");
    await new Promise((r) => s.on("listening", r));
    return s;
  });
  const api = `http://127.0.0.1:${srv.address().port}`;
  const j = async (p, b, method = "POST") => {
    const res = await fetch(api + p, { method, headers: { "content-type": "application/json", ...(method !== "GET" ? { origin: api } : {}) }, body: method === "GET" ? undefined : JSON.stringify(b || {}) });
    return { status: res.status, note: res.headers.get("x-run-observability-note"), body: res.status === 204 ? null : await res.json() };
  };
  try {
    await j("/api/reset", {});
    await fn(j, app);
  } finally {
    await j("/api/mode", { source: "mock" });
    await j("/api/reset", {});
    await stop(srv);
    delete process.env.PFO_ENV_FILE;
    delete process.env.STANDALONE_ENV;
  }
}

test("API: Real is refused 409 until configured; info says why", async () => {
  await withApi("", async (j) => {
    assert.equal((await j("/api/mode", { source: "real" })).status, 409);
    const info = await j("/api/info", null, "GET");
    assert.equal(info.body.realAvailable, false);
    assert.equal(info.body.gatewayCheckAvailable, false);
    assert.match(info.body.realReason, /PFO_OBO_ISSUER/);
    assert.equal((await j("/api/real/obo/run", { shape: "agent" })).status, 409);
  });
});

test("API: older gateway-check settings remain independently available without live OBO", async () => {
  await withApi("", async (j) => {
    const previous = Object.fromEntries(["PFO_GW_URL", "PFO_GW_APPS", "PFO_GW_KEY_LAB"].map((key) => [key, process.env[key]]));
    Object.assign(process.env, { PFO_GW_URL: "https://gateway.example", PFO_GW_APPS: "lab-banking-full", PFO_GW_KEY_LAB: "stub-key-not-called" });
    try {
      const info = await j("/api/info", null, "GET");
      assert.equal(info.body.realAvailable, true);
      assert.equal(info.body.gatewayCheckAvailable, true);
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});

test("API: configured Real switches, runs both shapes, lists the runs and Reset clears them", async () => {
  await withApi(settings(), async (j) => {
    const info = await j("/api/info", null, "GET");
    assert.equal(info.body.realAvailable, true);
    assert.equal(info.body.gatewayCheckAvailable, false, "OBO settings are not the older PFO_GW_* check settings");
    assert.equal((await j("/api/real/obo/run", { shape: "agent" })).status, 409, "mock mode: run refused");
    const sw = await j("/api/mode", { source: "real" });
    assert.equal(sw.status, 200);
    assert.equal(sw.body.source, "real");
    const view = await j("/api/real/obo", null, "GET");
    assert.deepEqual(view.body.shapes, { agent: true, gateway: true, actor: true });
    assert.ok(!JSON.stringify(view.body).includes(PASSWORD));
    assert.equal((await j("/api/real/obo/run", { shape: "agent", extra: 1 })).status, 400);
    const a = await j("/api/real/obo/run", { shape: "agent", refusal: true });
    assert.equal(a.status, 200);
    assert.equal(a.body.ok, true);
    const g = await j("/api/real/obo/run", { shape: "gateway" });
    assert.equal(g.status, 200);
    assert.equal((await j("/api/runs", null, "GET")).body.realRuns.length, 2);
    assert.equal((await j("/api/reset", {})).status, 200);
    assert.equal((await j("/api/runs", null, "GET")).body.realRuns.length, 0);
    noSecrets(a.body);
    noSecrets(g.body);
    assert.equal((await j("/api/mode", { source: "mock" })).body.source, "mock");
  });
});

test("API: a second run while one is in flight is refused 409, and the lock is released afterwards", async () => {
  await withApi(settings(), async (j) => {
    assert.equal((await j("/api/mode", { source: "real" })).status, 200);
    knob.delayMs = 300;
    const [a, b] = await Promise.all([j("/api/real/obo/run", { shape: "agent" }), j("/api/real/obo/run", { shape: "agent" })]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    knob.delayMs = 0;
    assert.equal((await j("/api/real/obo/run", { shape: "agent" })).status, 200);
  });
});

test("API: switching to Real lets exactly the configured hosts through the netguard; Mock takes them away again", async () => {
  const env = settings().split(base).join("https://pf.invalid").replace("https://pf.invalid/agent/mcp", "https://gw.invalid/agent/mcp").replace("https://pf.invalid/gw/mcp", "https://gw.invalid/gw/mcp");
  await withApi(env, async (j) => {
    const reach = (host) => fetch(`https://${host}/`, { signal: AbortSignal.timeout(4000) }).then(() => "reached", (e) => (/network blocked/.test(e.message) ? "blocked" : "allowed"));
    assert.equal(await reach("pf.invalid"), "blocked");
    assert.equal((await j("/api/mode", { source: "real" })).status, 200);
    assert.equal(await reach("pf.invalid"), "allowed", "the issuer host may be resolved and dialled");
    assert.equal(await reach("gw.invalid"), "allowed", "the door host too");
    assert.equal(await reach("elsewhere.invalid"), "blocked", "any other host is still refused");
    assert.equal((await j("/api/mode", { source: "mock" })).status, 200);
    assert.equal(await reach("pf.invalid"), "blocked");
  });
});

// ---- run observability (rule 27) in Real: what each layer logged for the run ---------------------------------------------------

async function withEs(hits, fn) {
  const seen = [];
  const es = http.createServer((req, res) => {
    let t = ""; req.on("data", (c) => { t += c; });
    req.on("end", () => {
      seen.push({ url: req.url, auth: req.headers.authorization, body: t });
      if (req.headers.authorization !== "ApiKey stub-read-key") return reply(res, 401, { error: "security_exception" });
      reply(res, 200, { hits: { hits: hits().map((message) => ({ _source: { "@timestamp": new Date().toISOString(), message, host: "pod-1" } })) } });
    });
  });
  await new Promise((r) => es.listen(0, "127.0.0.1", r));
  try { await fn(`http://127.0.0.1:${es.address().port}`, seen); } finally { await new Promise((r) => { es.closeAllConnections(); es.close(r); }); }
}

test("run observability, Real: one response row per frame the lab received, never simulated and never logged; every layer named; no secret or raw token", async () => {
  await withApi(settings(), async (j) => {
    await j("/api/mode", { source: "real" });
    assert.equal((await j("/api/run-observability", null, "GET")).status, 204, "no Real run yet");
    const run = (await j("/api/real/obo/run", { shape: "agent", refusal: true })).body;
    const { status, body: rec } = await j("/api/run-observability", null, "GET");
    assert.equal(status, 200);
    assert.deepEqual(assertRunObservability(rec), []);
    assert.equal(rec.source, "real");
    assert.equal(rec.runId, run.id);
    assert.ok(rec.rows.every((r) => r.origin !== "simulated" && r.origin !== "logged"), "no reader is configured, so nothing is logged");
    const resp = rec.rows.filter((r) => r.origin === "response");
    assert.deepEqual(resp.map((r) => r.layer), ["person", "agent", "gateway", "gateway"]);
    // The sign-in is an issuance, not a decision (info); PingFederate answering the exchange with a token, the door's accept and the control's refusal are.
    assert.deepEqual(resp.map((r) => r.outcome), ["info", "allowed", "allowed", "refused"]);
    assert.ok(resp.every((r) => /reply the lab received/.test(r.message)), "a reply is said to be a reply");
    // The control is the lab's own check: it is a genuine door refusal, and the row says plainly that the lab sent it on purpose.
    assert.match(resp[3].message, /^Control: the lab sent a made-up credential on purpose; the door is expected to refuse it\./);
    assert.equal(resp[3].detail.control, true);
    assert.ok(resp.slice(0, 3).every((r) => r.detail.control === undefined), "only the control row carries the flag");
    for (const layer of ["person", "agent", "gateway"]) assert.equal(rec.coverage[layer], "response");
    assert.equal(rec.coverage.authorize, "not-logged");
    assert.ok(["unreachable", "not-logged"].includes(rec.coverage.privilege));
    assert.match(rec.reasons.privilege, /RUN_OBS_ES_URL/);
    const text = JSON.stringify(rec);
    for (const x of [PASSWORD, AGENT_SECRET, SIGNIN_SECRET, ...minted]) assert.ok(!text.includes(x), "a secret or a raw token reached the record");
    // The row's time is the frame's own time (when the lab had the reply), inside the run's window.
    for (const r of resp) assert.ok(Date.parse(r.at) >= Date.parse(rec.window.from) && Date.parse(r.at) <= Date.parse(rec.window.to));
  });
});

test("run observability, Real: a run that stopped early has rows only for the frames that made a call, and a failed call is information, not allowed", async () => {
  await withApi(settings().replace(PASSWORD, "wrong"), async (j) => {
    await j("/api/mode", { source: "real" });
    await j("/api/real/obo/run", { shape: "gateway", refusal: true });
    const rec = (await j("/api/run-observability", null, "GET")).body;
    assert.deepEqual(assertRunObservability(rec), []);
    const resp = rec.rows.filter((r) => r.origin === "response");
    assert.deepEqual(resp.map((r) => [r.layer, r.outcome]), [["person", "info"]]);
    assert.equal(rec.summary.allowed, 0);
    assert.equal(rec.coverage.agent, "unreachable");
    assert.ok(!JSON.stringify(rec).includes("wrong"), "the typed password is not echoed");
  });
});

test("run observability, Real: the Elasticsearch reader's lines come back as logged rows with the product's own time, matched by the run's ids; the read key never leaves the server", async () => {
  const lines = () => [
    'level=info msg="Access token found for user: stub-user, client: agent-client"',
    'level=info msg="Proxying to: http://backend.example/mcp"',
    'level=info msg="something this lab has no matcher for"',
  ];
  await withEs(lines, async (esUrl, seen) => {
    await withApi(settings(), async (j) => {
      await j("/api/mode", { source: "real" });
      await j("/api/real/obo/run", { shape: "agent", refusal: false });
      const rec = (await j("/api/run-observability", null, "GET")).body;
      assert.deepEqual(assertRunObservability(rec), []);
      const logged = rec.rows.filter((r) => r.origin === "logged");
      assert.ok(logged.length >= 2, `logged rows: ${logged.length}`);
      assert.equal(rec.coverage.agent, "logged");
      assert.equal(rec.coverage.gateway, "logged", "a logged row wins over the response row");
      assert.ok(logged.every((r) => /^\d{4}-\d{2}-\d{2}T/.test(r.atExact)), "the source's own timestamp");
      assert.ok(logged.every((r) => r.matchedBy !== "id"), "no agent id is invented when Agent-side has no backend whoami report");
      assert.ok(rec.rows.filter((r) => r.origin === "response").length >= 3, "the lab's response rows are still there");
      assert.ok(seen.length >= 1 && seen.every((x) => x.auth === "ApiKey stub-read-key" && x.url.endsWith("/_search")), "only read-only searches, with the read key");
      assert.ok(!JSON.stringify(rec).includes("stub-read-key"), "the read key is not in the record");
    }, { runObsReaders: [new ElasticsearchReader({ url: esUrl, apiKey: "stub-read-key" })] });
  });
});

test("run observability, Real: a wrong read key makes the log layers unreachable with a reason; the run and the response rows still show", async () => {
  await withEs(() => [], async (esUrl) => {
    await withApi(settings(), async (j) => {
      await j("/api/mode", { source: "real" });
      await j("/api/real/obo/run", { shape: "agent", refusal: false });
      const res = await j("/api/run-observability", null, "GET");
      assert.equal(res.status, 200);
      const rec = res.body;
      assert.deepEqual(assertRunObservability(rec), []);
      assert.match(rec.reasons.resource, /refused the read credential|unreachable|HTTP 401/i);
      assert.ok(rec.rows.some((r) => r.origin === "response"));
      assert.ok(!JSON.stringify(rec).includes("wrong-key"));
    }, { runObsReaders: [new ElasticsearchReader({ url: esUrl, apiKey: "wrong-key" })] });
  });
});

test("run observability: a Real record is never served under Mock, and Mock has its own", async () => {
  await withApi(settings(), async (j) => {
    await j("/api/mode", { source: "real" });
    await j("/api/real/obo/run", { shape: "agent" });
    assert.equal((await j("/api/run-observability", null, "GET")).body.source, "real");
    await j("/api/mode", { source: "mock" });
    assert.equal((await j("/api/run-observability", null, "GET")).status, 204, "no Mock run yet: the Real record is not shown");
    await j("/api/run", { scenario: "happy-read" });
    assert.equal((await j("/api/run-observability", null, "GET")).body.source, "mock");
    await j("/api/mode", { source: "real" });
    assert.equal((await j("/api/run-observability", null, "GET")).body.source, "real");
  });
});

// ---- review fixes: only a policy point's decision is allowed or refused; a record is for the run asked for; Reset wins over a run in flight -------------

const exchangeRow = (rec) => rec.rows.find((r) => r.layer === "agent" && r.origin === "response");

test("run observability, Real: PingFederate's exchange is refused only for its refusal codes; invalid_client and other 4xx are information, and the row text never says refused beside info", async () => {
  await withApi(settings(), async (j) => {
    await j("/api/mode", { source: "real" });
    for (const [code, status, outcome] of [["invalid_grant", 400, "refused"], ["invalid_target", 400, "refused"], ["invalid_scope", 400, "refused"], ["access_denied", 403, "refused"],
      ["invalid_client", 401, "info"], ["invalid_request", 400, "info"], ["unauthorized_client", 400, "info"], ["server_error", 503, "info"]]) {
      knob.exchangeCode = code; knob.exchangeStatus = status;
      const run = (await j("/api/real/obo/run", { shape: "agent", refusal: false })).body;
      assert.equal(run.frames[1].response.error, code, "the frame carries the OAuth error code");
      const rec = (await j(`/api/run-observability?runId=${run.id}`, null, "GET")).body;
      assert.deepEqual(assertRunObservability(rec), []);
      const row = exchangeRow(rec);
      assert.equal(row.outcome, outcome, code);
      assert.equal(rec.summary.refused, outcome === "refused" ? 1 : 0, code);
      if (outcome === "refused") assert.match(row.message, new RegExp(`PingFederate refused the exchange: ${code}`));
      else assert.ok(!/refused/i.test(row.message), `an info row must not say refused: ${row.message}`);
      if (status >= 400 && status < 500 && outcome === "info") assert.match(row.message, /configuration or request problem, not an exchange decision/);
    }
  });
});

test("run observability, Real: a record is the run asked for: a failed attempt began no run, an unknown id is a 204 with its reason, a bad id is a 400", async () => {
  await withApi(settings(), async (j) => {
    await j("/api/mode", { source: "real" });
    const good = (await j("/api/real/obo/run", { shape: "agent", refusal: false })).body;
    assert.equal((await j("/api/real/obo/run", { shape: "nonsense" })).status, 400, "an attempt that began no run");
    const none = await j("/api/run-observability?runId=run-0-0", null, "GET");
    assert.equal(none.status, 204);
    assert.equal(none.note, "No run with that id in this mode");
    assert.equal((await j(`/api/run-observability?runId=${good.id}`, null, "GET")).body.runId, good.id);
    assert.equal((await j("/api/run-observability", null, "GET")).body.runId, good.id, "no runId: the newest finished run of the mode");
    assert.equal((await j("/api/run-observability?runId=a%20b", null, "GET")).status, 400);
    assert.equal((await j(`/api/run-observability?runId=${"x".repeat(65)}`, null, "GET")).status, 400);
    await j("/api/mode", { source: "mock" });
    assert.equal((await j(`/api/run-observability?runId=${good.id}`, null, "GET")).status, 204, "a Real run is not served in Mock mode");
  });
});

test("a Real run that started before Reset does not re-enter the stores when it finishes", async () => {
  await withApi(settings(), async (j) => {
    await j("/api/mode", { source: "real" });
    knob.delayMs = 250;
    const submitted = hits["/pf-ws/authn/flows/flow-abc-123"] || 0;
    const inFlight = j("/api/real/obo/run", { shape: "agent", refusal: false });
    // Reset only once the run is really in flight (its sign-in reached the stand-in, whose token endpoint then waits knob.delayMs).
    for (let i = 0; i < 200 && (hits["/pf-ws/authn/flows/flow-abc-123"] || 0) === submitted; i += 1) await new Promise((r) => setTimeout(r, 10));
    assert.equal((await j("/api/reset", {})).status, 200);
    const run = (await inFlight).body;
    assert.equal(run.ok, true, "the run itself still answered its caller");
    assert.equal((await j("/api/run-observability", null, "GET")).status, 204, "the stale run is not in the record store");
    assert.equal((await j(`/api/run-observability?runId=${run.id}`, null, "GET")).status, 204);
    assert.deepEqual((await j("/api/runs", null, "GET")).body.realRuns, [], "nor in the run list");
    knob.delayMs = 0;
    const after = (await j("/api/real/obo/run", { shape: "agent", refusal: false })).body;
    assert.equal((await j("/api/run-observability", null, "GET")).body.runId, after.id, "a run started after Reset is recorded");
  });
});

// ---- review fixes, second round ------------------------------------------------------------------------------------------------------------

test("a Real run in flight blocks a mode switch with a 409 {error, message}; an idle switch works both ways and 'Real not configured' is still its own 409", async () => {
  await withApi(settings(), async (j) => {
    assert.equal((await j("/api/mode", { source: "real" })).status, 200);
    knob.delayMs = 300;
    const inFlight = j("/api/real/obo/run", { shape: "agent", refusal: false });
    const before = hits["/pf-ws/authn/flows/flow-abc-123"] || 0;
    for (let i = 0; i < 200 && (hits["/pf-ws/authn/flows/flow-abc-123"] || 0) === before; i += 1) await new Promise((r) => setTimeout(r, 10));
    const blocked = await j("/api/mode", { source: "mock" });
    assert.equal(blocked.status, 409);
    assert.deepEqual(blocked.body, { error: "run_in_progress", message: "A Real run is still in progress: wait for it to finish before switching mode." });
    assert.equal((await j("/api/info", null, "GET")).body.source, "real", "the mode did not change");
    const run = (await inFlight).body;
    assert.equal(run.ok, true);
    knob.delayMs = 0;
    assert.equal((await j("/api/mode", { source: "mock" })).body.source, "mock", "idle: Real to Mock");
    assert.equal((await j("/api/mode", { source: "real" })).body.source, "real", "idle: Mock to Real");
    assert.equal((await j("/api/run-observability", null, "GET")).body.runId, run.id, "the run that was in flight finished under Real");
  });
  await withApi("", async (j) => {
    const r = await j("/api/mode", { source: "real" });
    assert.equal(r.status, 409);
    assert.match(r.body.error, /Real is not configured/, "the existing 409 is unchanged");
  });
});

test("the run deadline: a call that would start after it is not made (sign-in alone is three calls), and the row says so", async () => {
  const token = () => hits["/as/token.oauth2"] || 0;
  // Already past: nothing is called at all.
  let before = Object.values(hits).reduce((a, b) => a + b, 0);
  let run = await runReal(cfg(), { shape: "agent", refusal: true, deadlineMs: 0 });
  assert.equal(Object.values(hits).reduce((a, b) => a + b, 0), before, "no call was made");
  assert.equal(run.frames[0].state, "error");
  assert.equal(run.frames[0].deadline, true);
  assert.ok(run.frames.slice(1).every((f) => f.state === "skipped"));
  // Passes while the sign-in's second call is waiting: the third sign-in call (the code exchange) is never made.
  knob.flowDelayMs = 300;
  const t0 = token();
  run = await runReal(cfg(), { shape: "agent", refusal: false, deadlineMs: 150 });
  knob.flowDelayMs = 0;
  assert.equal(token() - t0, 0, "the sign-in's token call was not made after the deadline");
  assert.equal(run.frames[0].state, "error");
  assert.equal(run.frames[0].deadline, true);
  assert.match(run.frames[0].summary, /deadline passed before this call could start/);
  assert.deepEqual(run.frames.map((f) => f.state), ["error", "skipped", "skipped"]);
  const ev = observeRealRun({ run });
  assert.equal(ev.length, 1);
  assert.equal(ev[0].outcome, "info");
  assert.equal(ev[0].result, "no-reply");
  assert.match(ev[0].message, /deadline passed before this call could start, so it was not made\. There is no reply to show/);
  // The happy path is unchanged: the default deadline does not interfere.
  run = await runReal(cfg(), { shape: "agent", refusal: true });
  assert.equal(run.ok, true);
});

function countingReader() {
  const r = { name: "count", calls: 0, canRead: () => true, async readLines() { r.calls += 1; return { lines: [] }; } };
  return r;
}

test("a Real record is kept for 10 s per run: repeated reads (with or without runId) do not search again; a deliberate fresh read does; it expires; Reset drops it; Mock is never kept", async () => {
  const reader = countingReader();
  let t = 1_000_000;
  await withApi(settings(), async (j, app) => {
    await j("/api/mode", { source: "real" });
    const run = (await j("/api/real/obo/run", { shape: "agent", refusal: false })).body;
    assert.equal(reader.calls, 0);
    const first = await j(`/api/run-observability?runId=${run.id}`, null, "GET");
    const perRead = reader.calls;
    assert.ok(perRead >= 4, `one read searches each product once (${perRead})`);
    assert.equal(app.locals.recordCache.size, 1);
    assert.deepEqual((await j(`/api/run-observability?runId=${run.id}`, null, "GET")).body, first.body);
    assert.deepEqual((await j("/api/run-observability", null, "GET")).body, first.body, "the no-runId path honours it too");
    assert.equal(reader.calls, perRead, "no search was fired again");
    // The page's Re-read asks for a rebuild, which also refreshes what is kept.
    await j(`/api/run-observability?runId=${run.id}&fresh=1`, null, "GET");
    assert.equal(reader.calls, perRead * 2);
    await j("/api/run-observability", null, "GET");
    assert.equal(reader.calls, perRead * 2, "the rebuilt record is the one kept");
    // Expiry.
    t += 10_001;
    await j("/api/run-observability", null, "GET");
    assert.equal(reader.calls, perRead * 3, "after the TTL a read searches again");
    // Reset drops it.
    assert.equal(app.locals.recordCache.size, 1);
    await j("/api/reset", {});
    assert.equal(app.locals.recordCache.size, 0);
    // Mock records are built from the lab's own rows: nothing is kept and no reader is asked.
    await j("/api/mode", { source: "mock" });
    await j("/api/run", { scenario: "happy-read" });
    const calls = reader.calls;
    await j("/api/run-observability", null, "GET");
    assert.equal(reader.calls, calls, "no search for a Mock record");
    assert.equal(app.locals.recordCache.size, 0);
  }, { runObsReaders: [reader], recordTtlMs: 10_000, now: () => t });
});
