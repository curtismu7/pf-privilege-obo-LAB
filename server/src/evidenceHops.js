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

// Real evidence is a separate boundary from the raw frame response. It carries
// only the issued-token fields explicitly projected below, never arbitrary token-shaped text.
const redactRealText = (value) => typeof value === "string"
  // Error and explanatory prose never carries a token, including an embedded
  // JWT or an opaque bearer value. Typed issued-token fields bypass this text redactor.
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
  if (raw.fact) out.fact = raw.fact;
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
const hiddenParams = new Set(["dpop", "assertion", "client_assertion", "client_authentication"]);
const secretParameter = (name) => /authorization|cookie|secret|password|passwd|apikey|privatekey|accesskey|codeverifier|clientassertion|xactortoken|subjecttoken|actortoken|accesstoken|idtoken/i.test(String(name).replace(/[^A-Za-z0-9]/g, ""));
const publicRealText = (value) => redactRealText(value);
// Evidence is its own boundary. Raw credentials are copied only after matching
// the exact value this run issued, never merely because a parameter is named a
// token. Legacy fixtures and arbitrary upstream-looking values therefore fail closed.
function safeRealRequest(request = {}, run) {
  const out = {};
  if (typeof request.method === "string") out.method = publicRealText(request.method);
  if (typeof request.url === "string") out.url = publicRealText(request.url);
  const authorized = new Map();
  const signin = run.frames?.find((frame) => frame.id === "signin");
  const exchange = run.frames?.find((frame) => frame.id === "exchange");
  const actorGrant = run.frames?.find((frame) => frame.id === "actor-grant");
  if (exchange) authorized.set("subject_token", signin?.token?.raw ?? null);
  if (["agent", "gateway"].includes(run.shape)) {
    const door = run.frames?.find((frame) => frame.id === "door" && ["ok", "refused", "error"].includes(frame.state));
    if (door) authorized.set("authorization", exchange?.token?.raw ? `Bearer ${exchange.token.raw}` : null);
  }
  const frame = run.frames?.[0]; // buildRealEvidence passes the current frame first.
  if (run.shape === "actor" && frame?.id === "refused") {
    if (exchange?.token?.raw) authorized.set("authorization", `Bearer ${exchange.token.raw}`);
    authorized.set("x-actor-token", "<made-up credential>");
  } else if (run.shape === "actor" && ["door", "whoami"].includes(frame?.id) && ["ok", "refused", "error"].includes(frame.state)) {
    if (exchange?.token?.raw) authorized.set("authorization", `Bearer ${exchange.token.raw}`);
    if (actorGrant?.token?.raw) authorized.set("x-actor-token", `Bearer ${actorGrant.token.raw}`);
  }
  const value = (name, raw) => {
    const key = String(name).toLowerCase();
    if (authorized.has(key)) return authorized.get(key) === raw ? raw : "<hidden>";
    return hiddenParams.has(key) || secretParameter(name) ? "<hidden>" : publicRealText(raw == null ? "" : String(raw));
  };
  const params = [];
  const headers = {};
  for (const param of request.params || []) {
    const name = publicRealText(String(param?.name ?? ""));
    // These actual HTTP headers take the shared decoder's headers path. Keep
    // them out of its generic form list, which cannot preserve their meaning.
    if (["authorization", "x-actor-token", "x-actor-token-type"].includes(name.toLowerCase())) headers[name] = value(name, param?.value);
    else params.push({ name, value: value(name, param?.value) });
  }
  if (params.length) out.params = params;
  for (const [key, raw] of Object.entries(request.headers || {})) headers[publicRealText(key)] = value(key, raw);
  if (Object.keys(headers).length) out.headers = headers;
  return out;
}

const safeIssuedToken = (frame) => {
  const token = frame.token;
  if (frame.state !== "ok" || !token || typeof token.raw !== "string" || !token.raw) return null;
  if (!token.header && !token.claims) return { raw: token.raw, header: null, claims: null };
  // The shape is produced only by oboReal's decoder. Never copy a token-looking
  // value with incomplete or non-object decode fields into a new evidence card.
  if (!token.header || !token.claims || typeof token.header !== "object" || Array.isArray(token.header) || typeof token.claims !== "object" || Array.isArray(token.claims)) return null;
  return { raw: token.raw, header: token.header, claims: token.claims };
};

function safeRealResponse(response = {}) {
  const out = {};
  if (Number.isInteger(response.status)) out.status = response.status;
  for (const key of ["error", "tools", "inferred"]) {
    if (response[key] !== undefined) out[key] = JSON.parse(redactRealText(JSON.stringify(response[key])));
  }
  if (response.challenge && typeof response.challenge === "object") {
    const challenge = { present: response.challenge.present === true };
    if (typeof response.challenge.scheme === "string") challenge.scheme = redactRealText(response.challenge.scheme);
    const params = {};
    for (const [name, value] of Object.entries(response.challenge.params || {})) params[redactRealText(name)] = redactRealText(value);
    if (Object.keys(params).length) challenge.params = params;
    out.challenge = challenge;
  }
  return out;
}

export function buildRealEvidence(run, { validate = false } = {}) {
  const raw = [];
  for (const frame of run.frames || []) {
    const verdict = realVerdict(frame);
    const control = frame.id === "refused";
    const controlCompleted = Boolean(control && frame.state === "refused" && frame.controlCompleted === true);
    const basis = verdict === "skip" ? "not run" : control ? "control reply observed" : frame.id === "whoami" ? "backend whoami reply observed; no token decode" : "reply observed";
    const response = safeRealResponse(frame.response);
    if (frame.backend) response.body = { backend: frame.backend };
    if (frame.token?.hidden) delete response.body; // a legacy fixture must not smuggle token-shaped text into the projection
    // Parameter names tell the shared decoder the role; the browser decodes the exact raw value.
    const tokenKey = frame.id === "signin" ? "subject_token" : frame.id === "exchange" ? "access_token" : frame.id === "actor-grant" ? "actor_token" : null;
    const issued = tokenKey ? safeIssuedToken(frame) : null;
    if (issued) response.body = { [tokenKey]: issued.raw };
    else if (tokenKey) response.body = { issuance: "no raw issued token was projected" };
    const kind = frame.id === "signin" ? "sign-in" : frame.id === "exchange" ? "token-exchange" : frame.id === "actor-grant" ? "actor-token" : frame.id === "whoami" ? "tool-call" : "tools-list";
    const controlNote = verdict === "skip" ? "CONTROL NOT RUN: an earlier step did not complete; no control request or refusal occurred." : controlCompleted
      ? `CONTROL: ${run.shape === "actor" ? "the made-up actor was deliberately refused during the gateway exchange; this control did not call whoami again." : "the made-up credential was deliberately refused."}`
      : "CONTROL: this deliberate call received a refusal, but not the expected PingFederate actor-exchange HTTP 502. The expected control did not complete.";
    const note = [control ? controlNote : frame.title, verdict === "skip" ? "This frame was not reached; no check is claimed." : null, frame.summary, frame.inferred ? "Inferred, not reported. Issuer, audience and claims checks are inferred, not reported." : null].filter(Boolean).join(" ");
    raw.push({
      kind, from: "bff", to: ["sign-in", "token-exchange", "actor-token"].includes(kind) ? "idp" : "privilege",
      label: note,
      verdict: control && controlCompleted ? "ok" : verdict, control, basis, note,
      fact: controlCompleted ? "control completed" : undefined,
      title: control ? verdict === "skip" ? "CONTROL not run: no made-up credential was sent" : controlCompleted ? `CONTROL: ${run.shape === "actor" ? "made-up actor refused; whoami not called" : "made-up credential refused"}` : "CONTROL: unexpected refusal; expected exchange control not completed" : undefined,
      request: safeRealRequest(frame.request, { ...run, frames: [frame, ...(run.frames || [])] }), response,
    });
    if (run.shape !== "agent" && frame.id === "whoami" && frame.state === "ok" && frame.backend) {
      // Only backend-reported claims, never a newly decoded token or a lab-held value.
      const claims = Object.fromEntries(Object.entries({ sub: frame.backend.subject, act: frame.backend.actor, aud: frame.backend.audience, scope: frame.backend.scope, iss: frame.backend.issuer, client_id: frame.backend.clientId }).filter(([, value]) => value != null));
      const inferred = { status: 200, inferred: true };
      raw.push({ kind: "token-exchange", from: "privilege", to: "idp", verdict: "ok", basis: "inferred; the observed whoami response implies the gateway exchange", note: "INFERRED, not observed: the gateway exchanged the original subject token at PingFederate. The lab has no gateway exchange request, reply or original-token decode.", title: "Gateway → PingFederate: inferred exchange", request: {}, response: inferred });
      raw.push({ kind: "token-exchange", from: "idp", to: "privilege", verdict: "ok", basis: "inferred; claims observed by backend whoami, not by the lab holding this token", note: "INFERRED New token: PingFederate returned a replacement to the gateway. The lab never held the new token; only backend whoami claims are shown.", title: "New token (backend claims only)", tokenView: { role: "New token", note: "The lab never held the new token. These claims came from the backend's whoami response; the exchange itself is inferred." }, request: {}, response: { body: { claims }, ...inferred } });
      raw.push({ kind: "tool-dispatched", from: "privilege", to: "mcp", verdict: "ok", basis: "inferred; the observed whoami response implies backend dispatch", note: "INFERRED, not observed: the gateway sent the new token to the backend. Only the backend's whoami answer is observed.", title: "New token → backend: inferred dispatch", request: {}, response: inferred });
    }
  }
  if (run.shape === "agent") raw.push({ kind: "token-exchange", from: "privilege", to: "mcp", verdict: "skip", basis: "not run: Pass Agent Token mints no replacement", note: "Pass Agent Token: no new token comes from the gateway, so there is no additional token card or replacement-token/backend hop.", title: "No new token from the gateway", request: {}, response: {} });
  const hops = raw.map((hop, n) => {
    // All request/response fields have already passed the explicit issued-value
    // boundary above. Preserve only those values; this is not a global raw bypass.
    const out = finish({ ...hop, n: n + 1 }, { mock: false, tokens: "raw" });
    if (hop.title) out.title = hop.title;
    if (hop.tokenView) out.tokenView = hop.tokenView;
    if (hop.control) out.control = true;
    if (validate) {
      const problems = validateHop(out, catalog, { tokens: "raw" });
      if (problems.length) throw new Error(`Real Evidence projection: ${problems.join("; ")}`);
    }
    return out;
  });
  return hops;
}
