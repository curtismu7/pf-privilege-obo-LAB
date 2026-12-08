import { test } from "node:test";
import assert from "node:assert/strict";
import { SCENARIOS } from "../server/src/scenarios.js";
import { matchPrompt } from "../web/src/promptRouter.js";

const prompts = SCENARIOS.map((s) => ({ id: s.id, text: s.label, scenario: s }));

test("every catalog scenario is offered and routes deterministically", () => {
  assert.equal(prompts.length, 12);
  for (const p of prompts) assert.deepEqual(matchPrompt(p.text, prompts), { kind: "mock", scenario: p.scenario });
});

test("three explicit Real flows include their refusal controls", () => {
  for (const shape of ["agent", "gateway", "actor"]) {
    const prompt = { id: `real-${shape}`, text: `Real: ${shape}`, shape };
    assert.deepEqual(matchPrompt(prompt.text, prompts.concat(prompt)), { kind: "real", shape, refusal: true });
  }
});

test("unknown text asks for clarification and starts no run", () => {
  assert.deepEqual(matchPrompt("please invent a new flow for me", prompts), { kind: "unknown" });
  assert.equal(matchPrompt("OBO happy path (read tier)", prompts).scenario.id, "happy-read");
});
