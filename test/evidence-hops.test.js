import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildMockEvidence, buildRealEvidence } from "../server/src/evidenceHops.js";
import { validateHop } from "../server/src/vendor/hopDetail.mjs";

const catalog = JSON.parse(readFileSync(new URL("../server/src/vendor/hop-catalog.json", import.meta.url), "utf8"));
const claims = { iss: "https://issuer.invalid", sub: "priya.nair", aud: "https://door.invalid/mcp", act: { sub: "agent-example" }, client_id: "agent-client-example", scope: "mcp" };

function valid(hops, mock) {
  assert.deepEqual(hops.flatMap((h) => validateHop(h, catalog, { tokens: mock ? "raw" : "redact" })), []);
  for (const h of hops) {
    assert.equal(h.schema, "demo-hop/1");
    assert.equal(h.mock, mock);
    assert.equal(h.source, h.verdict === "skip" ? "not-run" : mock ? "mock" : "real");
  }
}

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
  assert.deepEqual(hops.map((h) => h.kind), ["sign-in", "token-exchange", "actor-token", "token-exchange"]);
  assert.equal(hops.at(-1).verdict, "deny");
  assert.equal(hops.at(-1).response.status, 502);
  assert.equal(hops.at(-1).response.body, "backend token exchange failed\n");
  assert.equal(hops.at(-1).response.headers["content-type"], "text/plain; charset=utf-8");
  assert.equal(hops.some((h) => h.kind === "tool-call" || h.kind === "tool-dispatched"), false);
  valid(hops, true);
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
