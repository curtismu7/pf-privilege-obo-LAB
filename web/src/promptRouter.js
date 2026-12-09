// Deliberately not a model: a prompt is an exact catalog choice. Free text is accepted only when it is a
// byte-for-byte copy of one of those choices; otherwise the agent asks the visitor to pick from All prompts.
export function matchPrompt(text, prompts = []) {
  const norm = (value) => String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
  const input = norm(text);
  const found = prompts.find((prompt) => norm(prompt.text) === input);
  if (!found) return { kind: "unknown" };
  if (found.shape) return { kind: "real", shape: found.shape, refusal: true };
  return { kind: "mock", scenario: found.scenario };
}

export function promptsFor(catalog, source = "mock") {
  const scenarios = (catalog?.scenarios || []).map((scenario) => ({ id: `mock-${scenario.id}`, text: scenario.label, scenario }));
  const shapes = [
    { shape: "agent", text: "Real: Agent-side Gateway OBO (Pass Agent Token)" },
    { shape: "gateway", text: "Real: Gateway OBO (exchange at the gateway)" },
    { shape: "actor", text: "Real: Two tokens (subject and X-Actor-Token)" },
  ].map((item) => ({ ...item, id: `real-${item.shape}` }));
  return source === "real" ? shapes : scenarios;
}
