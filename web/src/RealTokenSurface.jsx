import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
// This wrapper owns only the comparison and empty/Reset projection shared with
// Show details > Tokens. Supplied graph coordinates are fitted by the kit.
import ConsoleViews from "./agent-run/ConsoleViews.jsx";
import RealTokensView, { MockWhatChanged } from "./RealTokensView.jsx";
import "./ConsoleLayout.css";

// Wrap the pinned Console rather than editing its Active Tokens implementation.
// Real substitutes the server's claims projection; Mock keeps the kit's Tokens
// and adds its simulated server-projected comparison alongside them.
export default function RealTokenSurface(props) {
  const root = useRef(null);
  const [target, setTarget] = useState(null);
  const real = props.run?.mode === "real";
  const active = Boolean(props.run?.hops?.length);
  const widthCallback = useRef(props.onConsoleWidth);
  widthCallback.current = props.onConsoleWidth;
  useEffect(() => {
    const mark = () => {
      const main = root.current?.querySelector(".console-view");
      if (main) main.dataset.run = active ? "active" : "empty";
    };
    mark();
    const observer = new MutationObserver(mark);
    observer.observe(root.current, { subtree: true, childList: true });
    return () => observer.disconnect();
  }, [active]);
  useEffect(() => {
    if (!active) { setTarget(null); return; }
    const find = () => {
      const panel = root.current?.querySelector(".console-tokens") || null;
      const next = real ? panel : panel?.querySelector(".console-panel-body") || panel;
      setTarget(next);
      if (next) {
        // The pinned collapse leaves this card mounted. Keep its hidden state in
        // sync without editing that kit (or relying on CSS in jsdom).
        const collapsed = (real ? next : next.parentElement)?.dataset.collapsed === "true";
        const content = Array.from(next.children).find((child) => child.hasAttribute("data-real-token-panel"));
        if (content) content.hidden = collapsed;
      }
    };
    find();
    const observer = new MutationObserver(find);
    observer.observe(root.current, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-collapsed"] });
    return () => observer.disconnect();
  }, [active, real, props.run?.runKey]);
  useEffect(() => {
    let canvas = null;
    let dispose;
    const mount = () => {
      const next = root.current?.querySelector("[data-testid='console-diagram-canvas']") || null;
      if (next === canvas) return;
      dispose?.();
      canvas = next;
      dispose = widthCallback.current?.(canvas);
    };
    mount();
    const observer = new MutationObserver(mount);
    observer.observe(root.current, { subtree: true, childList: true });
    return () => { observer.disconnect(); dispose?.(); };
  }, []);
  useEffect(() => {
    const pinned = root.current?.querySelector(".console-tokens .console-panel-body") || null;
    // Real targets the whole Active Tokens region so the pinned empty body can
    // stay hidden. Mock keeps its original cards and appends below them.
    if (!active || !real || !pinned) return;
    pinned.hidden = true;
    return () => { pinned.hidden = false; };
  }, [active, real, props.run?.runKey, target]);
  // Lab-owned empty-state sizing leaves all pinned kit files and active dimensions unchanged.
  // Also attribute-hide on collapse: jsdom does not apply the stylesheet's matching collapsed rule.
  return <div ref={root} style={{ display: "contents" }}>
    <ConsoleViews {...props} layoutProps={{ onStartOver: props.onStartOver, evidence: props.evidence, agent: props.agent }} />
    {active && target && createPortal(<div data-real-token-panel="" hidden={(real ? target : target.parentElement)?.dataset.collapsed === "true"}>{
      real ? <RealTokensView shown={props.run?.hops || []} /> : <MockWhatChanged hops={props.run?.hops || []} />
    }</div>, target)}
  </div>;
}
