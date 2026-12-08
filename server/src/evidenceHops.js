// The lab adapter for the shared Evidence column. The existing Mock and Real engines stay authoritative: this only projects
// their results into demo-hop/1. Real gets one hop per frame, never an invented gateway-internal exchange, decision or log.
import { readFileSync } from "node:fs";
import { enrichHop, redact, validateHop } from "./vendor/hopDetail.mjs";

const catalog = JSON.parse(readFileSync(new URL("./vendor/hop-catalog.json", import.meta.url), "utf8"));

const MOCK_KIND = { nhi: "gateway-check", grant: "policy-check", cedar: "authorize-decision", backend: "tool-dispatched" };
const MOCK_LANE = { nhi: "gateway", grant: "privilege", cedar: "privilege", backend: "gateway" };
const STATUS_BODY = {
  401: { error: "unauthorized" },
  403: { error: "forbidden" },
};

const redactRealText = (value) => typeof value === "string"
  // An opaque bearer token is not a JWT and has no key in free prose.
  ? redact(value.replace(/\b(Bearer|DPoP)\s+[^\s,;]+/gi, "$1 [redacted]"), "", "redact")
  : value;

function finish(raw, { mock, extra = {}, tokens = mock ? "raw" : "redact" } = {}) {
  const hop = {
    schema: "demo-hop/1",
    ...raw,
    mock,
    source: raw.verdict === "skip" ? "not-run" : mock ? "mock" : "real",
    basis: raw.basis || (mock ? "checked" : "observed"),
  };
  const out = enrichHop(hop, catalog, extra, { tokens });
  // Real upstream summaries are free text, not trusted structure. Redact all
  // displayed prose too, while leaving the original raw Real frames untouched.
  out.label = mock ? out.label : redactRealText(out.label);
  out.note = mock ? out.note : redactRealText(out.note);
  out.narrative = mock ? out.narrative : redactRealText(out.narrative);
  out.schema = "demo-hop/1";
  return out;
}

function responseFromTrace(trace, run) {
  return {
    status: trace?.response?.status,
    headers: Object.keys(trace?.response?.headers || {}).length ? trace.response.headers : run.actorScenario && run.http === 502 ? { "content-type": "text/plain; charset=utf-8" } : {},
    body: run.actorScenario && run.http === 502 ? "backend token exchange failed\n" : trace?.response?.body ?? STATUS_BODY[trace?.response?.status] ?? {},
  };
}

export function buildMockEvidence(run, { validate = false } = {}) {
  const trace = run.trace;
  const request = trace?.request || { method: "POST", url: "/api/run", body: { scenario: run.scenario, tool: run.tool } };
  const response = trace?.response ? responseFromTrace(trace, run) : { status: run.http, headers: run.actorScenario && run.http === 502 ? { "content-type": "text/plain; charset=utf-8" } : {}, body: run.actorScenario && run.http === 502 ? "backend token exchange failed\n" : STATUS_BODY[run.http] || {} };
  const raw = [];
  const before = run.subjectToken?.claims;
  // Only ordinary Mock Pass Agent Token runs mint subject and OBO tokens here.
  // Actor runs do not return that first subject token, and the made-up-bearer
  // control deliberately performs neither issuer operation.
  const mintedOrdinary = !run.actorScenario && Boolean(before && run.token?.claims?.act !== before.act);
  if (mintedOrdinary) {
    raw.push({ kind: "sign-in", from: "bff", to: "idp", verdict: "ok", label: "Mock PingFederate signs in the person and issues the subject token.", request: { method: "POST", url: "/api/mint-subject", body: { user: before.sub, mock: true } }, response: { status: 200, body: { subjectToken: run.subjectToken, mock: true } } });
    raw.push({ kind: "token-exchange", from: "bff", to: "idp", verdict: "ok", label: "Mock PingFederate exchanges the subject token for the delegated OBO token.", request: { method: "POST", url: "/api/exchange", body: { subjectToken: run.subjectToken, mock: true } }, response: { status: 200, body: { accessToken: run.token, mock: true } } });
  } else if (run.scenario === "autonomous" && run.token?.claims && !run.token.claims.act) {
    raw.push({ kind: "token-exchange", from: "bff", to: "idp", verdict: "ok", label: "Mock PingFederate issues the agent's autonomous token: no person sign-in, delegated subject token or act claim.", request: { method: "POST", url: "/api/mint-autonomous", body: { agent: run.token.claims.sub, mock: true } }, response: { status: 200, body: { accessToken: run.token, mock: true } } });
  }
  if (run.actorScenario) {
    for (const hop of run.hops || []) {
      const common = { request, response };
      if (hop.stage === "actor-grant") raw.push({ ...common, kind: "actor-token", from: "bff", to: "idp", verdict: hop.ok ? "ok" : "deny", label: hop.reason, response: { status: hop.ok ? 200 : response.status, body: { actorToken: run.actorToken || { note: "No actor token is sent" }, control: Boolean(hop.control), issuance: true } } });
      else if (hop.stage === "actor-exchange") raw.push({ ...common, kind: "token-exchange", from: "gateway", to: "idp", verdict: hop.ok ? "ok" : "deny", label: hop.reason, response });
      else if (hop.stage === "backend") raw.push({ ...common, kind: "tool-call", from: "gateway", to: "mcp", verdict: hop.ok ? "ok" : "deny", label: hop.reason, response: { ...response, body: run.backend || response.body } });
    }
  } else {
    for (const hop of run.hops || []) {
      const kind = MOCK_KIND[hop.stage];
      if (!kind) continue;
      raw.push({ kind, from: MOCK_LANE[hop.stage] || "gateway", to: hop.stage === "nhi" ? "gateway" : hop.stage === "backend" ? "mcp" : "privilege", verdict: hop.ok ? "ok" : "deny", label: hop.reason || (hop.stage === "backend" ? "The mock backend verifies the forwarded token." : `${hop.stage} passed`), request, response: { ...response, ...(hop.stage === "cedar" && trace?.response?.body === null ? { body: { jsonrpc: "2.0", id: 1, error: { code: -32600, message: hop.reason } } } : {}) } });
    }
    // The actual runChain stopped early; its oboTrace still records exactly which later checks did not run.
    // Keep those checks visible without claiming they executed (source becomes "not-run" in finish).
    for (const decision of trace?.decisions || []) {
      if (decision.outcome !== "skipped") continue;
      const kind = MOCK_KIND[decision.id];
      if (!kind) continue;
      raw.push({ kind, from: MOCK_LANE[decision.id] || "gateway", to: decision.id === "backend" ? "mcp" : "privilege", verdict: "skip", label: decision.evidence, request, response });
    }
  }
  const hops = raw.map((hop, n) => {
    const { before: b, after: a, ...rest } = hop;
    const out = { ...finish({ ...rest, n: n + 1 }, { mock: true, extra: { ...(b || a ? { before: b, after: a } : {}), ...(hop.kind === "authorize-decision" ? { decision: { outcome: hop.verdict === "deny" ? "DENY" : "PERMIT", by: "the lab's simulated gateway", reasons: [hop.label] } } : {}) } }) };
    if (validate) {
      const problems = validateHop(out, catalog, { tokens: "raw" });
      if (problems.length) throw new Error(`Mock Evidence projection: ${problems.join("; ")}`);
    }
    return out;
  });
  return hops;
}

const realVerdict = (frame) => frame.state === "skipped" ? "skip" : frame.state === "refused" ? "deny" : frame.state === "error" ? "error" : "ok";

export function buildRealEvidence(run, { validate = false } = {}) {
  return (run.frames || []).map((frame, n) => {
    const verdict = realVerdict(frame);
    const token = frame.token ? { hash: frame.token.hash, kind: frame.token.kind, length: frame.token.length, lifetimeSec: frame.token.lifetimeSec, claims: frame.token.claims } : null;
    const response = { ...(frame.response || {}) };
    if (token) response.body = { token: { ...token, raw: "***redacted***" } };
    else if (frame.backend) response.body = { backend: frame.backend };
    const kind = frame.id === "signin" ? "sign-in" : frame.id === "exchange" ? "token-exchange" : frame.id === "actor-grant" ? "actor-token" : frame.id === "whoami" ? "tool-call" : "tools-list";
    const from = kind === "tool-call" ? "bff" : "bff";
    const to = ["sign-in", "token-exchange", "actor-token"].includes(kind) ? "idp" : "privilege";
    const note = [verdict === "skip" ? "This frame was not reached; no check is claimed." : frame.title, frame.summary, frame.inferred ? "Inferred, not reported. Issuer, audience and claims checks are inferred, not reported." : null].filter(Boolean).join(" ");
    const request = { ...(frame.request || {}) };
    if (Array.isArray(request.params)) request.params = request.params.map((param) => ["subject_token", "actor_token", "Authorization", "X-Actor-Token"].includes(param.name) ? { ...param, value: "[redacted]" } : param);
    if (request.headers) request.headers = Object.fromEntries(Object.entries(request.headers).map(([key, value]) => ["authorization", "x-actor-token"].includes(key.toLowerCase()) ? [key, "Bearer [redacted]"] : [key, value]));
    const out = finish({ n: n + 1, kind, from, to, verdict, basis: verdict === "skip" ? "inferred" : "observed", note, request, response }, { mock: false });
    if (validate) {
      const problems = validateHop(out, catalog, { tokens: "redact" });
      if (problems.length) throw new Error(`Real Evidence projection: ${problems.join("; ")}`);
    }
    return out;
  });
}
