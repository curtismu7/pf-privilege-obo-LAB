// The compact wire name is also the UI-facing comparison name.
// Backend aliases (subject, audience, issuer, clientId, actor) are accepted here.
// Server-only original claims enter this projection. Only the six mapped claim
// facts (and no JWT, header, signature, original decode or unrecognized field)
// are returned for browser display.
const CLAIMS = [
  ["sub", "subject"],
  ["aud", "audience"],
  ["scope", "scope"],
  ["iss", "issuer"],
  ["client_id", "clientId"],
  ["act", "actor"],
];
const NOT_PRESENT = "not present in the token the lab sent";
const NOT_REPORTED = "not reported by the backend";
const decodedClaims = (value) => value && typeof value === "object" && !Array.isArray(value) ? value : null;
const project = (value) => typeof value === "string" || typeof value === "number" || typeof value === "boolean"
  ? value
  : Array.isArray(value) ? value.slice(0, 20).filter((item) => typeof item === "string")
  : value && typeof value === "object" && typeof value.sub === "string" ? { sub: value.sub, ...(value.act && typeof value.act === "object" && typeof value.act.sub === "string" ? { act: { sub: value.act.sub } } : {}) }
  : value == null ? null : String(value);

export const backendClaims = (value = {}) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) value = {};
  return Object.fromEntries(CLAIMS.map(([name, alias]) => {
    const original = value[name] ?? value[alias];
    return [name, original == null ? null : project(original)];
  }));
};

export function diffTokenClaims({ subject, actor, backend, shape } = {}) {
  if (shape === "agent") return null;
  // There is no public decode fallback: an opaque or malformed original means
  // the comparison is unavailable. An empty object is a valid decoded token
  // with no claims; null is not evidence that every claim is absent.
  const originalSubject = decodedClaims(subject);
  const originalActor = decodedClaims(actor);
  if (!originalSubject || (shape === "actor" && !originalActor)) return null;
  const incoming = { subject: backendClaims(originalSubject), actor: originalActor ? backendClaims(originalActor) : null };
  const outgoing = backendClaims(backend);
  const rows = CLAIMS.map(([name]) => {
    // In the two-token shape, only sub and client_id come from the actor token;
    // its scope/audience do not describe the subject's replacement. The actor
    // token's sub does not imply an act that was already in the subject token.
    const before = actor && (name === "sub" || name === "client_id") ? incoming.actor[name] : incoming.subject[name];
    const after = outgoing[name];
    // A backend omission is not evidence of removal. No current projection can
    // claim an actually reported absence, so this deliberately has no Removed.
    const status = after == null ? "Not reported" : before == null ? "Added" : JSON.stringify(before) === JSON.stringify(after) ? "Unchanged" : "Changed";
    return { name, incoming: { subject: incoming.subject[name] ?? NOT_PRESENT, ...(actor ? { actor: name === "act" ? NOT_PRESENT : incoming.actor[name] ?? NOT_PRESENT } : {}) }, outgoing: after ?? NOT_REPORTED, status };
  });
  return { title: "What changed", omitted: ["exp", "iat", "jti"], rows };
}
