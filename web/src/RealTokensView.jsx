import React from "react";
import Json from "./components/JsonPane.jsx";
import "./RealTokensView.css";

// Only the server's mapped claim projection is inspected. Never run a token
// decoder here: the response deliberately contains no original token or decode.
const text = (value) => value && typeof value === "object" ? JSON.stringify(value, null, 2) : String(value);

export function WhatChanged({ hop, simulated = false, testId = "what-changed" }) {
  const diff = hop?.response?.body?.tokenClaimComparison;
  return <section className="what-changed" aria-label="What changed" data-testid={testId}>
    <h3>{simulated ? "What changed (simulated)" : "What changed"}</h3>
    {!diff ? <p data-testid="comparison-unavailable">Claim comparison unavailable.</p> : <>
      <p>Claim values on the way in and in the New token. The sent token strings are not shown.</p>
      <div className="what-changed__scroll" tabIndex={0} role="region" aria-label={`${simulated ? "Simulated token comparison" : "Token comparison"}; scroll horizontally for all columns`}><table>
        <thead><tr><th>Claim</th><th>Subject token</th>{diff.rows.some((row) => row.incoming.actor !== undefined) && <th>Actor token</th>}<th>New token</th><th>Status</th></tr></thead>
        <tbody>{diff.rows.map((row) => <tr key={row.name} data-status={row.status}>
          <th scope="row"><code>{row.name}</code></th><td>{text(row.incoming.subject)}</td>{diff.rows.some((r) => r.incoming.actor !== undefined) && <td>{text(row.incoming.actor)}</td>}<td>{text(row.outgoing)}</td><td><strong>{row.status}</strong></td>
        </tr>)}</tbody>
      </table></div>
      <p>Left out: {diff.omitted.join(", ")}. The lab cannot see those claims on the New token. "Not reported" means the backend did not report a claim; it does not mean Removed.</p>
    </>}
  </section>;
}

export function MockWhatChanged({ hops = [] }) {
  const hop = [...hops].reverse().find((step) => step.mock && step.response?.body?.tokenClaimComparison);
  return <section className="mock-token-comparison"><h3>Token comparison (simulated)</h3><p>{hop ? "The token values and claim displays above are the shared Mock teaching example." : "This scenario makes no gateway replacement-token comparison."}</p>{hop && <WhatChanged hop={hop} simulated testId="mock-what-changed" />}</section>;
}

export default function RealTokensView({ shown = [] }) {
  const cards = shown.filter((hop) => hop.tokenView?.role === "New token" && hop.response?.body?.claims);
  const agent = shown.some((hop) => hop.tokenView?.role === "No new token from the gateway");
  const lead = cards.length ? "Sent tokens are not shown. Only the New token's backend-reported claims appear." : "No new token from the gateway. Sent tokens are not shown.";
  return <div className="tk tkc real-tokens" data-testid="tokens-view">
    <p className="tkc-lead" data-testid="real-token-secrecy">{lead}</p>
    <div className="real-token-comparison">
      {cards.map((hop) => <React.Fragment key={hop.n}>
        <section className="real-token-claims" aria-label="New token (backend claims only)" data-testid="token-card-1">
          <h3>New token (backend claims only)</h3>
          <Json value={hop.response.body.claims} label="Claims: backend whoami observations" testId="tokens-claims" hot={["aud", "scope", "act"]} decode={false} />
          <p className="ev-muted">{hop.tokenView.note}</p>
        </section>
        <WhatChanged hop={hop} />
      </React.Fragment>)}
      {agent && <section className="what-changed" aria-label="No new token" data-testid="token-card-1"><p data-testid="no-new-gateway-token">No new token from the gateway</p></section>}
      {!cards.length && !agent && <p className="empty-state" data-testid="tokens-empty">Run a gateway flow to see the replacement token's backend-observed claims.</p>}
    </div>
  </div>;
}
