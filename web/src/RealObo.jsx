import React, { useEffect, useRef, useState } from "react";
import FloatingDialog from "./floating-dialog/FloatingDialog";
import Json from "./components/JsonPane.jsx";
import { useApi, postJson } from "./api.js";
import AdminLookup from "./AdminLookup.jsx";
import { RawToken } from "./agent-run/TokensView.jsx";

// Real mode: every frame opens a pop-out with the request, response and backend's
// claims. This demo shows its issued tokens through the shared token kit's decoder;
// client secrets, password and the made-up control credential never reach this page.

const SHAPES = [
  { id: "agent", label: "Agent-side (Pass Agent Token)", blurb: "The agent trades the person's ID token for an access token and calls the door. Privilege checks the token." },
  { id: "gateway", label: "Gateway OBO (Auth Mode OBO)", blurb: "The same exchange, then the gateway makes a second one for the backend, and the backend reports what it saw." },
  { id: "actor", label: "Two tokens (actor)", blurb: "After the subject exchange, the same PingFederate client gets an actor token with client_credentials. Authorization carries the subject (sub = user); X-Actor-Token carries that actor. PingFederate validates the actor during the gateway's exchange—the gateway does not—and there is no may-act rule. SPIRE actors and a raw user token as subject are outside this demo." },
];
const PILL = { ok: "pill yes", refused: "pill partial", error: "pill no", skipped: "pill" };
const STATE_WORD = { ok: "ok", refused: "refused", error: "failed", skipped: "skipped" };
const stateWord = (frame) => frame.id === "refused" && frame.state === "refused"
  ? frame.controlCompleted === true ? "CONTROL completed" : "CONTROL: expected result not observed"
  : STATE_WORD[frame.state] || frame.state;

function FrameDetail({ frame }) {
  return (
    <div data-testid="frame-detail">
      <p>{frame.summary}</p>
      {frame.request && (
        <section>
          <h3>Sent</h3>
          <p className="mono">{frame.request.method} {frame.request.url}</p>
          <Json value={frame.request.params} label="Request parameters: passwords, client secrets and made-up control credentials hidden" testId="frame-params" decode={false} />
        </section>
      )}
      {frame.response && (
        <section>
          <h3>Came back</h3>
          <Json value={frame.response} label="Response" testId="frame-response" decode={false} />
        </section>
      )}
      {frame.note && <p className="hint" data-testid="frame-note">{frame.note}</p>}
      {frame.token && (
        <section data-testid={frame.token.hidden ? "frame-token-hidden" : "frame-token"}>
          <h3>{frame.token.kind}: {frame.token.hidden ? "withheld" : "issued by PingFederate"}</h3>
          {frame.token.hidden ? <p className="hint">No credential is displayed for this unavailable or legacy frame. Nothing is invented.</p> : frame.token.header && frame.token.claims ? <>
            <RawToken raw={frame.token.raw} />
            <Json value={{ header: frame.token.header, claims: frame.token.claims }} label="Decoded header and claims: decoded here for education; signature not verified" testId="frame-token-claims" decode={false} />
          </> : <>
            <pre aria-label="Raw opaque token" data-testid="frame-token-opaque">{frame.token.raw}</pre>
            <p className="hint" data-testid="frame-token-unreadable">Unreadable: this issued opaque value has no decoded header or claims. Nothing is invented.</p>
          </>}
          <p className="hint" data-testid="frame-token-note">{frame.token.note}</p>
        </section>
      )}
      {frame.backend && (
        <section>
          <h3>What the backend reported</h3>
          <Json value={frame.backend} label="Backend" testId="frame-backend" decode={false} hot={["subject", "actor", "audience"]} />
        </section>
      )}
      {frame.inferred && <p className="hint" data-testid="frame-inferred"><strong>Inferred, not reported:</strong> {frame.inferred}</p>}
      {frame.spec?.length > 0 && (
        <section>
          <h3>What the specs say</h3>
          <ul className="real-spec">
            {frame.spec.map((s) => <li key={s.ref}><strong>{s.ref}</strong>: {s.note}</li>)}
          </ul>
        </section>
      )}
    </div>
  );
}

export default function RealObo({ onRan }) {
  const view = useApi("/api/real/obo");
  const [picked, setPicked] = useState(null);
  const [refusal, setRefusal] = useState(true);
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(null);
  const runGeneration = useRef(0);

  useEffect(() => {
    const reset = () => {
      // The server discards an old Real run at Reset. Its already-running HTTP
      // response must not restore frames or replace the cleared run-record target.
      runGeneration.current += 1;
      setRun(null);
      setError(null);
      setOpen(null);
      setBusy(false);
    };
    window.addEventListener("pfo:reset", reset);
    return () => window.removeEventListener("pfo:reset", reset);
  }, []);

  const cfg = view.data;
  const available = (id) => Boolean(cfg?.shapes?.[id]);
  // The default is the first shape that is configured, so a lab with only the gateway door starts on it.
  const shape = picked ?? (available("agent") ? "agent" : available("gateway") ? "gateway" : available("actor") ? "actor" : "agent");
  const choose = (id) => { runGeneration.current += 1; setPicked(id); setRun(null); setError(null); setOpen(null); setBusy(false); };

  const start = async () => {
    const generationAtStart = runGeneration.current;
    const stale = () => runGeneration.current !== generationAtStart;
    setBusy(true); setError(null); setOpen(null);
    // The page announces runs so the Story bar can say whose turn it is (ok is false only when the request itself failed; the refusal frame is an expected run).
    window.dispatchEvent(new CustomEvent("pfo:run-start"));
    try {
      const r = await postJson("/api/real/obo/run", { shape, refusal });
      if (stale()) return;
      if (r.status === 200) { setRun(r.body); setError(null); onRan?.(r.body?.id); }
      else { setRun(null); setError(r.body?.error || `HTTP ${r.status}`); onRan?.(null); }
      window.dispatchEvent(new CustomEvent("pfo:run-end", { detail: { ok: r.status === 200 } }));
    } catch (err) {
      if (stale()) return;
      setRun(null); setError(`Could not reach the lab: ${String(err?.message || err).slice(0, 120)}`); onRan?.(null);
      window.dispatchEvent(new CustomEvent("pfo:run-end", { detail: { ok: false } }));
    } finally { if (!stale()) setBusy(false); }
  };
  const controlSkip = (f) => f.id === "whoami" && f.state === "skipped" && run?.shape === "actor" && run.frames.some((x) => x.id === "refused" && x.state === "refused");
  const stoppedEarly = run?.frames?.some((f) => f.state === "skipped" && !controlSkip(f));
  const completedControl = run?.ok && run?.frames?.some((f) => f.id === "refused" && f.state === "refused" && f.controlCompleted === true);

  const frame = run?.frames?.find((f) => f.n === open) || null;
  return (
    <section className="card" data-testid="real-obo" aria-labelledby="real-obo-h">
      <h2 id="real-obo-h">Real on-behalf-of run</h2>
      <p className="hint">
        Live calls: the person signs in, the agent exchanges, and Privilege's door answers. Each step is a numbered frame; open one to see what was sent and what came back.
        {cfg?.configured ? ` Signing in as ${cfg.user}.` : ""}
      </p>
      {cfg && !cfg.configured && <p className="hint" data-testid="real-obo-unconfigured">{cfg.reason}</p>}
      <div className="flow-controls" role="group" aria-label="Which shape">
        {SHAPES.map((s) => (
          <button key={s.id} type="button" className={shape === s.id ? "scenario-btn pressed" : "scenario-btn"} aria-pressed={shape === s.id} disabled={!available(s.id)}
            title={available(s.id) ? s.blurb : "Not configured in this lab's .env"} onClick={() => choose(s.id)}>
            {s.label}
          </button>
        ))}
      </div>
      <p className="hint">{SHAPES.find((s) => s.id === shape).blurb} The issued subject and actor tokens are shown raw and decoded for this demo. Passwords, client secrets and made-up control credentials are hidden; only backend whoami claims describe a gateway New token.</p>
      <div className="flow-controls">
        <label><input type="checkbox" checked={refusal} onChange={(e) => setRefusal(e.target.checked)} /> CONTROL: {shape === "actor" ? "send a valid subject with a garbage actor (expected HTTP 502; whoami is not called)" : "try a made-up token (expected refusal)"}</label>
        <button type="button" className="real-run" disabled={busy || !available(shape)} onClick={start} data-testid="real-obo-run">
          {busy ? "Running…" : "Run live"}
        </button>
      </div>
      {error && <p className="run-result refused" role="alert" data-testid="real-obo-error">{error}</p>}
      {run && (
        <div data-testid="real-obo-frames">
          <p className="hint" data-testid="real-run-completion">{run.ok ? completedControl ? "Run completed, including its CONTROL" : "Run completed" : stoppedEarly ? "Run stopped early" : "Run finished with a failure"} in {run.ms} ms.</p>
          <ol className="real-frames">
            {run.frames.map((f) => (
              <li key={f.n}>
                <button type="button" className="real-frame" onClick={() => setOpen(f.n)} data-testid={`frame-${f.n}`} aria-label={`Frame ${f.n}: ${f.title}`}>
                  <span className="real-frame__n">{f.n}</span>
                  <span className="real-frame__body">
                    <strong>{f.title}</strong>
                    <span>{f.summary}</span>
                  </span>
                  <span className={PILL[f.state] || "pill"}>{controlSkip(f) ? "CONTROL: whoami not called" : stateWord(f)}</span>
                  {f.ms != null && <span className="hint">{f.ms} ms</span>}
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
      <FloatingDialog isOpen={Boolean(frame)} onClose={() => setOpen(null)} title={frame ? `Frame ${frame.n}: ${frame.title}` : "Frame"} ariaLabel="Frame detail"
        defaultWidth={520} defaultHeight={null} placement="right" storageKey="real-obo-frame" singletonKey="real-obo-frame" testId="frame-dialog">
        {frame && <FrameDetail frame={frame} />}
      </FloatingDialog>
      <AdminLookup config={cfg} />
    </section>
  );
}
