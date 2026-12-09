import React from "react";
import { NO_CALL, answeredRef, callOf, callText, statusOf } from "./evidence/calls";
import { actorOf, readsReal, txt } from "./evidence/lanes";
import "./evidence/evidence.css";

// This lab's Real-view adapter, selected by Vite's alias for EvidenceColumn.
// The shared kit remains byte-identical. It classifies every 5xx as failure;
// this run's explicitly flagged expected refusal is completed CONTROL evidence.
export function outcomeOf(hop, hops) {
  if (hop.verdict === "ok" && hop.control && hop.fact === "control completed") {
    const status = Number(callOf(hop, hops).response?.status ?? hop.response?.status);
    if (status >= 400 && status <= 599) return ["CONTROL completed", "ok"];
  }
  return SharedOutcome(hop, hops);
}

// Preserve the pinned classifier's order and words for every other hop.
export function SharedOutcome(hop, hops) {
  const other = { deny: ["Refused", "bad"], held: ["Held", "warn"], obligation: ["Needs approval", "warn"], error: ["Failed", "bad"], skip: ["Not run", "info"] };
  if (other[hop.verdict]) return other[hop.verdict];
  const call = callOf(hop, hops);
  const status = Number(call.response?.status ?? hop.response?.status);
  if (status >= 500) return ["Failed", "bad"];
  if (status >= 400) return ["Refused", "bad"];
  if (call.kind === "answer" || (status >= 200 && status < 400)) return ["Allowed", "ok"];
  return ["Sent", "sent"];
}

// Same table as the shared RunRecord, with only the local outcome function
// above. This avoids mutating a shared component's DOM after it renders.
export default function RealRunRecord({ hops = [], selected = null, onSelect }) {
  if (!hops.length) return null;
  const ran = hops.filter((h) => h.verdict !== "skip");
  const realCount = ran.filter((h) => h.source === "real").length;
  const real = realCount > 0 && realCount === ran.length ? "true" : realCount > 0 ? "mixed" : "false";
  const badge = real === "true" ? "Real" : real === "mixed" ? `Mixed: ${realCount} of ${ran.length} steps real` : "Simulated";
  const callCell = (h) => {
    const call = callOf(h, hops);
    if (call.kind === "answer") return `${statusOf(call) || "reply"} to ${answeredRef(call)}`;
    if (call.kind === "recorded" && (call.request?.method || call.request?.url)) return `${callText(call, { compact: true }).replace(/\?\S*/, "?…")}${statusOf(call) ? ` → ${statusOf(call)}` : ""}`;
    return NO_CALL;
  };
  return (
    <section className="rr card" aria-label="Run record" data-testid="run-record">
      <header className="rr__head"><h3 className="rr__title">Run record</h3><span className="rr__src" data-real={real}><span aria-hidden="true">●</span> {badge}</span></header>
      <div className="rr__scroll"><table className="rr__table">
        <thead><tr><th scope="col">Hop</th><th scope="col">Who</th><th scope="col">What</th><th scope="col">API call</th><th scope="col">Outcome</th></tr></thead>
        <tbody>{hops.map((h) => (
          <tr key={h.n} aria-current={h.n === selected ? "step" : undefined} onClick={() => onSelect?.(h.n)} data-testid={`rr-row-${h.n}`} data-hop-index={h.n}>
            <td><button type="button" className="rr__n" onClick={(e) => { e.stopPropagation(); onSelect?.(h.n); }} aria-label={`Step ${h.n}: show it`}>{h.n}</button></td>
            <td>{actorOf(h.from, readsReal(h, hops)).label} to {actorOf(h.to, readsReal(h, hops)).label}</td>
            <td>{txt(h.title)}{real === "mixed" && h.source !== "real" && h.verdict !== "skip" && <> <span className="rr__sim">Simulated</span></>}</td>
            <td><code className="rr__call">{callCell(h)}</code></td>
            <td>{(() => { const [word, state] = outcomeOf(h, hops); return <span className="rr__out" data-state={state}><span aria-hidden="true">●</span> {word}</span>; })()}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </section>
  );
}
