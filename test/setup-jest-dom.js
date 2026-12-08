// The vendored gateway-trace test uses jest-dom matchers and relies on RTL cleaning up between tests.
import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

// Match the shared kit's test setup: jsdom has no layout, so React Flow needs nominal dimensions.
class RO { observe() {} unobserve() {} disconnect() {} }
globalThis.ResizeObserver ||= RO;
globalThis.DOMMatrixReadOnly ||= class { constructor() { this.m22 = 1; } };
Object.defineProperties(HTMLElement.prototype, {
  offsetWidth: { configurable: true, get() { return 200; } },
  offsetHeight: { configurable: true, get() { return 80; } },
});
Element.prototype.scrollIntoView ||= function () {};
window.scrollTo = () => {};

afterEach(() => cleanup());
// The Real-or-mock modal remembers a dismissal in sessionStorage; every test starts with it open again.
afterEach(() => { try { sessionStorage.clear(); } catch { /* none */ } });
