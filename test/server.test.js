import { test } from "node:test";
import assert from "node:assert/strict";
import { buildServer, readState } from "../server/src/index.js";
import { stop, startVerified } from "./test-helpers.js";
import * as pf from "../server/src/pf.js";

const HOST = "localhost:7812";
const PORT = 0;

async function withServer(fn) {
  process.env.LAB_ALLOWED_HOSTS = "localhost:7812,127.0.0.1:7812";
  // Hermetic: a developer's real settings (the lab .env, the shared settings file) must not turn Real on in a test.
  process.env.PFO_ENV_FILE = "/dev/null";
  process.env.STANDALONE_ENV = "/dev/null";
  const srv = await startVerified(async () => {
    const s = buildServer().listen(PORT, "127.0.0.1");
    await new Promise((r) => s.on("listening", r));
    return s;
  });
  const addr = srv.address();
  const base = `http://127.0.0.1:${addr.port}`;
  const j = async (p, b, method = "POST") => {
    const res = await fetch(base + p, {
      method,
      headers: { "content-type": "application/json", ...(method !== "GET" && b ? { origin: base } : {}) },
      body: method === "GET" ? undefined : JSON.stringify(b || {})
    });
    return { status: res.status, body: await res.json() };
  };
  try {
    await j("/api/reset", {});
    await fn(j, base);
  } finally {
    await j("/api/mode", { source: "mock" });
    await j("/api/reset", {});
    await stop(srv);
  }
}

test("health contract", async () => {
  await withServer(async (j, base) => {
    const res = await fetch(base + "/api/health", { headers: { host: HOST } });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.contract, "demo-health/1");
    assert.equal(body.source, "mock");
  });
});

test("happy path runs the full chain with user in sub and agent in act.sub", async () => {
  await withServer(async (j) => {
    const r = await j("/api/run", { scenario: "happy-read" });
    assert.equal(r.status, 200);
    assert.equal(r.body.http, 200);
    assert.equal(r.body.ok, true);
    const stages = r.body.hops.map((h) => h.stage);
    assert.deepEqual(stages, ["nhi", "grant", "cedar", "backend", "done"]);
    assert.match(r.body.hops.at(-1).reason, /sub=priya\.nair/);
    assert.match(r.body.hops.at(-1).reason, /act\.sub=agent-client-example/);
  });
});

test("admin tier allows ClusterHealthTool", async () => {
  await withServer(async (j) => {
    const r = await j("/api/run", { scenario: "happy-admin" });
    assert.equal(r.body.http, 200);
  });
});

test("cedar-block: Active policy refuses SearchIndexTool without the scope", async () => {
  await withServer(async (j) => {
    const r = await j("/api/run", { scenario: "cedar-block" });
    assert.equal(r.body.http, 400);
    const stopped = r.body.hops.at(-1);
    assert.match(stopped.reason, /-32600/);
    assert.match(stopped.reason, /scope-search-guard/);
  });
});

test("cedar-actsub: a second trusted agent passes the identity and the grant, then the act.sub policy refuses it", async () => {
  await withServer(async (j) => {
    const r = await j("/api/run", { scenario: "cedar-actsub" });
    assert.equal(r.body.http, 400);
    const stages = r.body.hops.map((h) => `${h.stage}:${h.ok}`);
    assert.ok(stages.includes("nhi:true"), "the identity must accept the second agent");
    assert.ok(stages.includes("grant:true"), "the grant must allow the tool");
    const stopped = r.body.hops.at(-1);
    assert.match(stopped.reason, /-32600/);
    assert.match(stopped.reason, /act-sub-guard/);
    assert.match(stopped.reason, /act\.sub to be agent-client-example/);
    assert.doesNotMatch(stopped.reason, /scope-search-guard/, "the scope policy must not be the one that refused");
  });
});

test("cedar-actsub: the approved agent with the scope is NOT refused by the act.sub policy", async () => {
  await withServer(async (j) => {
    const r = await j("/api/run", { scenario: "happy-read", tool: "SearchIndexTool", scope: "mcp search:example" });
    assert.equal(r.body.http, 200);
    assert.equal(r.body.ok, true);
  });
});

test("cedar-actsub: without the identity listing the second agent, it is refused at the NHI, not Cedar", async () => {
  await withServer(async (j) => {
    // Same token shape, but through the normal scenario config (required claims list one agent only).
    const token = pf.mintOboToken({
      user: "user-a", agent: "agent-b-example", clientId: "agent-b-example",
      audience: "https://gateway.example.com/mcp-example/mcp", scope: "mcp search:example", issuer: "https://pf.example.com"
    });
    const r = await j("/api/run", { token, tool: "SearchIndexTool" });
    assert.equal(r.body.http, 401);
    const nhi = r.body.hops.find((h) => h.stage === "nhi");
    assert.equal(nhi.ok, false);
    assert.match(nhi.reason, /required claim "(act\.sub|client_id)" does not match/);
  });
});

test("act emitted as text is refused at the NHI with the measured log reason", async () => {
  await withServer(async (j) => {
    const r = await j("/api/run", { scenario: "act-text" });
    assert.equal(r.body.http, 401);
    assert.match(r.body.hops[0].reason, /required claim "act\.sub" does not match/);
  });
});

test("wrong audience is refused at the NHI", async () => {
  await withServer(async (j) => {
    const r = await j("/api/run", { scenario: "wrong-audience" });
    assert.equal(r.body.http, 401);
    assert.match(r.body.hops[0].reason, /audience/);
  });
});

test("no matching grant rule is a bare 403", async () => {
  await withServer(async (j) => {
    const r = await j("/api/run", { scenario: "no-grant" });
    assert.equal(r.body.http, 403);
    assert.match(r.body.hops[1].reason, /policy denied/);
  });
});

test("garbage bearer is 401 at sign-in", async () => {
  await withServer(async (j) => {
    const r = await j("/api/run", { scenario: "garbage" });
    assert.equal(r.body.http, 401);
    assert.match(r.body.hops[0].reason, /not a three-part token|bad signature/);
  });
});

test("autonomous shape (sub=agent, no act) is refused by the act.sub required claim", async () => {
  await withServer(async (j) => {
    const r = await j("/api/run", { scenario: "autonomous" });
    assert.equal(r.body.http, 401);
    assert.match(r.body.hops[0].reason, /required claim "act\.sub" does not match/);
  });
});

test("two-token Mock scenarios: one token, an explicit client-credentials actor, and the garbage actor refusal", async () => {
  await withServer(async (j) => {
    const catalog = await j("/api/catalog", null, "GET");
    assert.deepEqual(catalog.body.scenarios.filter((s) => s.group === "Two tokens (actor)").map((s) => s.id), ["actor-one-token", "actor-two-tokens", "actor-garbage-actor"]);
    const one = await j("/api/run", { scenario: "actor-one-token" });
    const two = await j("/api/run", { scenario: "actor-two-tokens" });
    const bad = await j("/api/run", { scenario: "actor-garbage-actor" });
    assert.equal(one.body.http, 200);
    assert.equal(two.body.http, 200);
    assert.equal(bad.body.http, 502);
    assert.equal(bad.body.ok, false);
    assert.deepEqual(one.body.backend.actor, { sub: "privilege-gw-obo", act: { sub: "agent-client-example" } });
    assert.deepEqual(two.body.backend.actor, { sub: "agent-client-example", act: { sub: "agent-client-example" } });
    assert.equal(bad.body.backend, null);
    assert.equal(bad.body.trace.response.body, "backend token exchange failed\n");
    assert.equal(Buffer.byteLength(bad.body.trace.response.body), 30);
    assert.equal(bad.body.trace.response.headers["content-length"], "30");
    assert.equal(bad.body.trace.response.headers["content-type"], "text/plain; charset=utf-8");
    assert.match(bad.body.hops.at(-1).reason, /^Gateway HTTP 502 backend token exchange failed:/);
    assert.equal(one.body.headers["X-Actor-Token"], undefined);
    assert.equal(two.body.headers["X-Actor-Token"], "Bearer <mock actor token>");
    assert.equal(two.body.headers["X-Actor-Token-Type"], "urn:ietf:params:oauth:token-type:access_token");
    assert.equal(bad.body.headers["X-Actor-Token"], "Bearer <mock garbage actor token>");
    assert.equal(two.body.actorToken.claims.sub, "agent-client-example");
    assert.equal(two.body.actorToken.claims.client_id, "agent-client-example");
    assert.equal(two.body.actorToken.claims.scope, "mcp");
    assert.equal(two.body.actorToken.hash.length, 8);
    assert.equal(two.body.actorToken.raw, undefined);
    assert.equal(bad.body.hops.at(-1).stage, "actor-exchange");
    assert.match(bad.body.hops.at(-1).reason, /PingFederate exchange .* refused bad signature/);
    assert.equal(bad.body.hops.some((h) => h.stage === "backend"), false);
    assert.equal(two.body.trace.source, "mock");
    assert.equal(two.body.trace.request.headers["X-Actor-Token-Type"], "urn:ietf:params:oauth:token-type:access_token");
    assert.equal(two.body.trace.decisions.every((d) => d.basis === "checked"), true);
    assert.equal(one.body.trace.request.headers["X-Actor-Token"], undefined, "one token must not invent an actor header in its trace");
    assert.equal(one.body.trace.request.headers["X-Actor-Token-Type"], undefined);
    assert.equal(bad.body.actorToken.raw, undefined);
    assert.equal(bad.body.actorToken.hash.length, 8);
    assert.ok(!bad.body.actorToken.claims, "a malformed actor has no claims, and is not a valid credential rejected by its scenario name");
    assert.match(bad.body.trace.request.headers["X-Actor-Token"], /^Bearer <token, 19 characters, kept on the server>$/);
    assert.ok(!JSON.stringify(two.body).includes("actor.token.raw"));
    for (const id of ["actor-one-token", "actor-two-tokens", "actor-garbage-actor"]) {
      const run = (await j("/api/run", { scenario: id })).body;
      const record = (await j(`/api/run-observability?runId=${run.id}`, null, "GET")).body;
      assert.equal(record.source, "mock");
      const exchangeRows = record.rows.filter((r) => r.layer === "gateway" && /PingFederate/.test(r.message) && /actor token|actor_token/.test(r.message));
      assert.equal(exchangeRows.length, 1, JSON.stringify(record.rows));
      assert.equal(exchangeRows[0].outcome, id === "actor-garbage-actor" ? "refused" : "allowed");
      assert.ok(record.rows.filter((r) => r.origin !== "not-logged").every((r) => r.origin === "simulated"));
      assert.ok(!/logged/.test(record.rows.map((r) => r.origin).filter((o) => o !== "not-logged").join(",")));
    }
  });
});

test("run records never contain a raw token", async () => {
  await withServer(async (j) => {
    for (const s of ["happy-read", "garbage", "cedar-block"]) {
      const r = await j("/api/run", { scenario: s });
      assert.ok(!JSON.stringify(r.body).includes("garbage.token.value"));
      assert.ok(r.body.token.hash && r.body.token.hash.length === 8);
    }
  });
});

test("mode: real refused 409, mock accepted", async () => {
  await withServer(async (j) => {
    const real = await j("/api/mode", { source: "real" });
    assert.equal(real.status, 409);
    const bad = await j("/api/mode", { source: "bogus" });
    assert.equal(bad.status, 400);
    const mock = await j("/api/mode", { source: "mock" });
    assert.equal(mock.status, 200);
    assert.equal(mock.body.source, "mock");
  });
});

test("info reports realAvailable false", async () => {
  await withServer(async (j, base) => {
    const res = await fetch(base + "/api/info", { headers: { host: HOST } });
    const body = await res.json();
    assert.equal(body.realAvailable, false);
    assert.equal(body.source, "mock");
  });
});

test("catalog serves steps, scenarios and issues", async () => {
  await withServer(async (j, base) => {
    const res = await fetch(base + "/api/catalog", { headers: { host: HOST } });
    const body = await res.json();
    assert.equal(body.steps.length, 7);
    assert.ok(body.opening && body.opening.headline && /MCP tool/.test(body.opening.headline));
    assert.equal(body.scenarios.length, 12);
    assert.equal(body.issues.length, 12);
    const verified = body.issues.find((i) => i.id === "obo-staging");
    assert.match(verified.title, /verified end to end/i);
    assert.match(verified.what, /2026-11-13/);
    assert.match(verified.what, /2026-12-08/);
    assert.match(verified.what, /sub = user.*act\.sub = agent/);
    assert.ok(!body.issues.some((i) => /not yet proven end to end/i.test(i.title)));
    assert.ok(body.does.length >= 5);
    assert.ok(body.cant.length >= 4);
  });
});

test("exchange refuses a bad subject token and mints OBO claims for a good one", async () => {
  await withServer(async (j) => {
    const bad = await j("/api/exchange", { subjectToken: "nope" });
    assert.equal(bad.status, 400);
    const subj = await j("/api/mint-subject", { user: "priya.nair" });
    assert.equal(subj.status, 200);
    const ex = await j("/api/exchange", { subjectToken: subj.body.token });
    assert.equal(ex.status, 200);
    assert.equal(ex.body.claims.sub, "priya.nair");
    assert.equal(ex.body.claims.act.sub, "agent-client-example");
  });
});

test("host check refuses unknown non-loopback hosts", async () => {
  const srv = await startVerified(async () => {
    const s = buildServer().listen(0, "127.0.0.1");
    await new Promise((r) => s.on("listening", r));
    return s;
  });
  const port = srv.address().port;
  // Use node:http directly: fetch forbids setting the Host header.
  const { request } = await import("node:http");
  const status = await new Promise((resolve) => {
    const req = request({ host: "127.0.0.1", port, path: "/api/health", headers: { host: "evil.example.com" } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.end();
  });
  assert.equal(status, 403);
  await stop(srv);
});

test("cross-origin write refused (origin mismatch)", async () => {
  const srv = await startVerified(async () => {
    const s = buildServer().listen(0, "127.0.0.1");
    await new Promise((r) => s.on("listening", r));
    return s;
  });
  const port = srv.address().port;
  const res = await fetch(`http://127.0.0.1:${port}/api/run`, {
    method: "POST",
    headers: { "content-type": "application/json", host: HOST, origin: "http://evil.example.com" },
    body: JSON.stringify({ scenario: "happy-read" })
  });
  assert.equal(res.status, 403);
  await stop(srv);
});

test("reset clears runs", async () => {
  await withServer(async (j) => {
    await j("/api/run", { scenario: "happy-read" });
    assert.ok(readState().runs.length > 0);
    await j("/api/reset");
    assert.equal(readState().runs.length, 0);
  });
});

test("pf verify: signature check and decode", () => {
  const t = pf.mintOboToken({ user: "u", agent: "a", clientId: "c", audience: "x", scope: "s", issuer: "i" });
  assert.equal(pf.verify(t).ok, true);
  assert.equal(pf.verify("garbage.token.value").ok, false);
  assert.equal(pf.verify("garbage.token.value").reason, "bad signature");
  const tampered = t.replace(/.$/, (c) => (c === "A" ? "B" : "A"));
  assert.equal(pf.verify(tampered).ok, false);
  assert.equal(pf.verify(tampered).reason, "bad signature");
});
