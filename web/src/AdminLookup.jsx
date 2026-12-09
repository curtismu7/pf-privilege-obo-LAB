import React from "react";
import Json from "./components/JsonPane.jsx";

// Owner-supplied snapshot, not a tenant API read. Do not invent unsupplied tool names.
const DOORS = [
  { door: "lab-obo-pf", policies: { "lab-obo-pf-key-grant": { tools: ["whoami"] }, "lab-obo-pf-permit": { tools: [] } } },
  { door: "lab-pftoken-full", policies: { "lab-pftoken-key-grant": { "opensearch:read": { tools: ["ListIndexTool", "SearchIndexTool", "CountTool"] }, "opensearch:admin": { tools: ["9 tools; names not included in this snapshot"] } } } },
];
const FLOWS = [
  { flow: "Agent-side", objects: "pf-route-c-test → privilege-gw-obo", operation: "pf-route-c-test signs the person in. privilege-gw-obo exchanges the subject with audience for the Pass Agent Token door; the gateway creates no replacement." },
  { flow: "Gateway OBO", objects: "aiDemoPfGwOboPolicy; pf-route-c-test; privilege-gw-obo", operation: "The agent exchanges with resource. The gateway exchanges subject_token with the same resource/scope through aiDemoPfGwOboPolicy; PingFederate returns the backend token to the gateway." },
  { flow: "Two tokens", objects: "privilege-gw-obo; aiDemoPfGwOboPolicy", operation: "privilege-gw-obo gets a separate client_credentials actor (resource + mcp scope). The gateway includes actor_token in its exchange; PingFederate validates it." },
];

export default function AdminLookup({ config }) {
  const pf = config?.pingFederate || {};
  return <div className="real-admin-lookup" aria-label="Where to look">
    <details>
      <summary>Where to look — Privilege <span className="hint">snapshot 2026-12-08</span></summary>
      <p>Open <code>https://console.privilege.pingone.com</code> → Agentic Apps → doors and policies. This is a dated, owner-supplied snapshot, not a live tenant inventory.</p>
      <Json value={{ snapshot: "2026-12-08", doors: DOORS }} label="Privilege policies and allowed tools" testId="privilege-snapshot" decode={false} />
    </details>
    <details>
      <summary>Where to look — PingFederate</summary>
      <p>Admin console: OAuth Server → Clients → <strong>pf-route-c-test</strong> and <strong>privilege-gw-obo</strong>; Applications → OAuth → policies → <strong>aiDemoPfGwOboPolicy</strong>. Check each flow's subject, resource/audience, scope and actor grant there.</p>
      <Json value={{ address: pf.address || config?.issuerHost || "Not configured", adminAccess: pf.adminAccess || "Use your PingFederate administrative console and credentials.", policy: pf.policy || "aiDemoPfGwOboPolicy", clients: pf.clients || ["pf-route-c-test", "privilege-gw-obo"], flows: FLOWS }} label="PingFederate objects and admin operations" testId="pf-lookup" decode={false} />
    </details>
  </div>;
}
