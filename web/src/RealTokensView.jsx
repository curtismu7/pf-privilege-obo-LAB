import React from "react";
import Json from "./components/JsonPane.jsx";
import { host } from "./agent-run/tokenChain.js";

// Real originals stay server-side. This lab-owned view intentionally does not
// inspect request markers or run the shared JWT decoder: only backend whoami
// claims projected by the server are eligible for the one New-token card.
export default function RealTokensView({ shown }) {
  const cards = shown.filter((hop) => hop.tokenView?.role === "New token" && hop.response?.body?.claims);
  const noReplacement = shown.some((hop) => hop.title === "No new token from the gateway");
  return <div className="tk tkc real-tokens" data-testid="tokens-view">
    {!cards.length && <p className="empty-state" data-testid="tokens-empty">{noReplacement ? "Pass Agent Token: no new token comes from the gateway. Original token values and decodes stay server-side, so there are no token cards." : "No backend whoami claims are available for a New token. Run a gateway flow to see its backend-observed claims; original token values and decodes never reach this page."}</p>}
    {cards.map((hop) => {
      const claims = hop.response.body.claims;
      return <React.Fragment key={hop.n}>
        <p className="tkc-lead"><strong>{cards.length === 1 ? "1 token" : `${cards.length} tokens`}</strong> in this run. New-token fields are backend whoami observations; the lab never held the token.</p>
        <ol className="tkc-chain" aria-label="Tokens in this run, in order">
          <li><button type="button" className="tkc-card" aria-pressed="true" data-testid="token-card-1">
            <span className="tkc-card__top"><span className="tkc-num" aria-hidden="true">1</span><b>New token</b></span>
            <span className="tkc-card__who"><span className="ev-muted">by</span> {host(claims.iss)} {claims.aud != null && <><span className="ev-muted">for</span> {host(claims.aud)}</>}</span>
            <span className="tkc-card__state">Backend whoami claims only: the lab never held the new token.</span>
            <span className="tkc-life"><span className="tkc-life__t">Token lifetime not reported by backend whoami; the lab cannot show an expiry or lifetime bar.</span></span>
            <span className="tkc-card__seen ev-muted">Step {hop.n}: inferred from backend whoami</span>
          </button></li>
        </ol>
        <section className="tkc-detail" aria-label="Token 1: New token" data-testid="tokens-detail">
          <h3 className="tkc-h"><span className="tkc-num" aria-hidden="true">1</span>New token</h3>
          <p className="tkc-what">{hop.tokenView.note}</p>
          <p className="ev-muted">No raw token or token decode is available: these are only the claims the backend reported. The gateway exchange is inferred, not observed by the lab.</p>
          <Json value={claims} label="Claims: backend whoami observations" testId="tokens-claims" hot={["aud", "scope", "act"]} decode={false} />
        </section>
      </React.Fragment>;
    })}
  </div>;
}
