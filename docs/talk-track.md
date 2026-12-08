# Talk track — PF → Privilege OBO Lab

One-liner: "An AI agent acts for a signed-in person. This lab shows how the person's identity
stays with the person, the agent gets its own auditable identity, and Privilege decides what
the agent may do — and every refusal you'll see here is one we actually hit."

## The walk (about 6 minutes)

1. **Read the Mock modal.** The page opens on a MOCK pop-up: everything is simulated in-process; nothing leaves the machine;
   tokens are mock and labelled. (10 seconds — say it, click Got it, don't dwell.)
2. **Point at the opening card.** The story starts on the AI side: an agent is calling
   `tools/call SearchIndexTool` on an MCP server through the Privilege gateway. Two questions
   decide the call — who is asking, and what is acting for them. Everything else on the page
   is how the call comes to carry both answers.
3. **Pick "OBO happy path" and press Simulate.** Watch the walk: SSO → token exchange →
   NHI → grant → Cedar → backend. Open "Token claims": `sub` is the person, `act.sub` is the
   agent. That one claim pair is the whole story: the MCP call says who the person is AND
   which agent acted.
4. **Pick "Cedar blocks by scope".** Same tool call, now refused. The grant let the tool
   through; the AI policy refused it. HTTP 400, JSON-RPC -32600, the policy name is in the
   reason. This is the difference between "what tools exist" (grant) and "is THIS call
   allowed" (policy).
5. **Pick "act emitted as text \"{}\"".** The honest war story: the token was signed by the
   right PingFederate and the issuer matched, but the mapping produced the text `"{}"` instead
   of an object. Refused. Fix the mapping expression, not the identity.
6. **Pick "Autonomous shape".** sub = agent, no act. Refused by the required claim. The point:
   the OBO shape is what keeps the person in the loop — an agent can't quietly drop them.
7. **Optional: pick "Two tokens (actor)".** This is a separate gateway-OBO simulation, not the Pass Agent Token chain. Run **One token**: the gateway is the outer actor and the agent is nested. Run **Two tokens**: the same PingFederate client separately issues a client-credentials token for the actor, and the agent is now the outer actor with itself nested. The person stays in `sub`; the first agent exchange has no `actor_token`. `Authorization` carries the subject; `X-Actor-Token` and its access-token type header carry the actor only to the gateway. PingFederate validates the actor in the gateway's exchange, not the gateway, and this demo has no may-act rule. Finally run **Garbage actor**: the gateway returns the expected HTTP 502 after PingFederate refuses the exchange, and there is no backend result. Every value and trace here is simulated; no live result is claimed. SPIRE actors and using a raw user token as subject are outside the demo.
8. **Scroll to "Issues we hit".** Don't read all twelve. Say: "every card here cost us real
   time on a real tenant; the fix is on the card." Call out one blocker (POSTed grants deleted
   in seconds) and the Honesty card (what's verified vs staging).
9. **Close on the customer story:** agents keep their identity in the customer's own
   PingFederate; Privilege governs which MCP tools they reach with no Privilege-issued secret;
   disabling the identity or revoking the key switches the agent off without touching the user.

## If asked…

- **"Is the OBO shape live?"** — The autonomous-agent shape is verified end to end on our
  tenant. The OBO claim shape fits the same identity settings per Ping but was in staging as
  of 2026-10-23. The lab says so; don't overclaim.
- **"Why does the backend get the same token?"** — Pass Agent Token forwards it unchanged;
  we proved it with a whoami tool that echoed every claim. Down-scoping needs an exchange in
  front of the gateway.
- **"What about the audience?"** — No wildcards. We use the exact agent-app URL end to end;
  Ping's guidance is the gateway audience, per-MCP is open. It's an Open decision card.
- **"Mock or real?"** — Both. Mock runs fully offline with labelled placeholder headers, claims summaries, computed traces and simulated observability; raw Mock tokens never enter run records. Real offers all three shapes: the existing Agent-side and Gateway OBO runs, plus Two tokens (actor), which reuses `lab-obo-pf`, requests the actor by client credentials and calls `tools/list` then `whoami`. The attached implementation is stub-tested only: do not call a tenant during a demo rehearsal. For the owner-run actor check, use `lab-obo-pf` and `lab-obo-pf-key`, confirm the door policy first, and expect HTTP 502 only from the deliberate garbage-actor control. Never infer a successful `whoami` after that refusal. Real frames and `response` observability rows come from received replies, not claimed product logs.
