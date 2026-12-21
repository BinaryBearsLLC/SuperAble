export const MENU_STYLES = `
/*
 * Host page CSS (e.g. "div { display: none }", "div:empty", transforms) beats normal
 * :host rules. !important declarations inside the shadow tree win over the page's,
 * even the page's own !important ones, so the overlay cannot be broken from outside.
 */
:host {
  all: initial !important;
  display: block !important;
  position: fixed !important;
  inset: 0 !important;
  z-index: 2147483647 !important;
  pointer-events: none !important;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
  color: #f8fafc !important;
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

.sa-root {
  --sa-scale: 1;
  --sa-bg: #0f172a;
  --sa-surface: #1e293b;
  --sa-surface-hover: #273449;
  --sa-border: #334155;
  --sa-text: #f8fafc;
  --sa-muted: #cbd5e1;
  --sa-accent: #38bdf8;
  --sa-accent-strong: #0284c7;
  --sa-focus: #facc15;
  --sa-success: #22c55e;
  --sa-danger: #f87171;
  --sa-radius: calc(10px * var(--sa-scale));
  --sa-font-base: calc(14px * var(--sa-scale));
  --sa-font-sm: calc(12.5px * var(--sa-scale));
  --sa-font-lg: calc(18px * var(--sa-scale));
  position: fixed;
  inset: 0;
  pointer-events: none;
  font-size: var(--sa-font-base);
  line-height: 1.45;
  color: var(--sa-text);
}

.sa-root.sa-readable {
  font-family: "Atkinson Hyperlegible", "Verdana", "Tahoma", "DejaVu Sans", sans-serif;
  letter-spacing: 0.04em;
  word-spacing: 0.14em;
  line-height: 1.65;
}

.sa-root.sa-reduce-motion *,
.sa-root.sa-reduce-motion *::before,
.sa-root.sa-reduce-motion *::after {
  transition: none !important;
  animation: none !important;
}

/* Floating trigger button */
.sa-trigger {
  position: fixed;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: calc(8px * var(--sa-scale));
  min-height: calc(44px * var(--sa-scale));
  padding: calc(10px * var(--sa-scale)) calc(14px * var(--sa-scale));
  border: 2px solid var(--sa-accent);
  border-radius: 999px;
  background: var(--sa-bg);
  color: var(--sa-text);
  font-family: inherit;
  font-size: var(--sa-font-base);
  font-weight: 700;
  letter-spacing: inherit;
  word-spacing: inherit;
  cursor: pointer;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
  transition: background-color 140ms ease, transform 140ms ease;
}

.sa-trigger:hover {
  background: var(--sa-surface);
  transform: translateY(-1px);
}

.sa-trigger svg {
  width: calc(20px * var(--sa-scale));
  height: calc(20px * var(--sa-scale));
  flex-shrink: 0;
}

/* Corner positioning for trigger button */
.sa-root.pos-top-left .sa-trigger {
  top: 16px;
  left: 16px;
}

.sa-root.pos-top-right .sa-trigger {
  top: 16px;
  right: 16px;
}

.sa-root.pos-bottom-left .sa-trigger {
  bottom: 16px;
  left: 16px;
}

.sa-root.pos-bottom-right .sa-trigger {
  bottom: 16px;
  right: 16px;
}

/* Backdrop & modal container */
.sa-backdrop {
  position: fixed;
  inset: 0;
  pointer-events: auto;
  background: rgba(2, 6, 23, 0.62);
  display: flex;
  padding: 16px;
}

.sa-backdrop[hidden] {
  display: none;
}

.sa-root.pos-top-left .sa-backdrop {
  align-items: flex-start;
  justify-content: flex-start;
}

.sa-root.pos-top-right .sa-backdrop {
  align-items: flex-start;
  justify-content: flex-end;
}

.sa-root.pos-bottom-left .sa-backdrop {
  align-items: flex-end;
  justify-content: flex-start;
}

.sa-root.pos-bottom-right .sa-backdrop {
  align-items: flex-end;
  justify-content: flex-end;
}

.sa-panel {
  width: min(calc(420px * var(--sa-scale)), calc(100vw - 32px));
  max-height: calc(100vh - 32px);
  display: flex;
  flex-direction: column;
  background: var(--sa-bg);
  border: 2px solid var(--sa-border);
  border-radius: calc(14px * var(--sa-scale));
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.65);
  overflow: hidden;
}

.sa-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: calc(10px * var(--sa-scale));
  padding: calc(14px * var(--sa-scale)) calc(16px * var(--sa-scale));
  background: var(--sa-surface);
  border-bottom: 1px solid var(--sa-border);
}

.sa-title-group {
  display: flex;
  align-items: center;
  gap: calc(8px * var(--sa-scale));
  min-width: 0;
}

.sa-title {
  margin: 0;
  font-size: var(--sa-font-lg);
  font-weight: 700;
  color: var(--sa-text);
}

.sa-badge {
  padding: calc(2px * var(--sa-scale)) calc(7px * var(--sa-scale));
  border-radius: 999px;
  background: rgba(56, 189, 248, 0.16);
  border: 1px solid rgba(56, 189, 248, 0.45);
  color: var(--sa-accent);
  font-size: calc(11px * var(--sa-scale));
  font-weight: 700;
  white-space: nowrap;
}

.sa-close {
  min-width: calc(40px * var(--sa-scale));
  min-height: calc(40px * var(--sa-scale));
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1.5px solid var(--sa-border);
  border-radius: var(--sa-radius);
  background: var(--sa-bg);
  color: var(--sa-text);
  font-family: inherit;
  font-size: calc(20px * var(--sa-scale));
  line-height: 1;
  cursor: pointer;
}

.sa-close:hover {
  background: var(--sa-surface-hover);
  border-color: var(--sa-accent);
}

.sa-body {
  overflow-y: auto;
  padding: calc(16px * var(--sa-scale));
  display: flex;
  flex-direction: column;
  gap: calc(18px * var(--sa-scale));
}

.sa-section {
  display: flex;
  flex-direction: column;
  gap: calc(10px * var(--sa-scale));
}

.sa-section-title {
  margin: 0;
  font-size: var(--sa-font-sm);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--sa-accent);
}

/* Quick presets grid */
.sa-presets-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: calc(8px * var(--sa-scale));
}

.sa-preset-btn {
  width: 100%;
  min-height: calc(52px * var(--sa-scale));
  padding: calc(10px * var(--sa-scale)) calc(12px * var(--sa-scale));
  border: 1.5px solid var(--sa-border);
  border-radius: var(--sa-radius);
  background: var(--sa-surface);
  color: var(--sa-text);
  font-family: inherit;
  font-size: var(--sa-font-base);
  letter-spacing: inherit;
  word-spacing: inherit;
  text-align: left;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: calc(12px * var(--sa-scale));
  transition: background-color 120ms ease, border-color 120ms ease;
}

.sa-preset-btn:hover {
  background: var(--sa-surface-hover);
  border-color: var(--sa-accent);
}

.sa-preset-btn[aria-pressed="true"] {
  background: rgba(2, 132, 199, 0.22);
  border-color: var(--sa-accent);
}

.sa-preset-text {
  display: flex;
  flex-direction: column;
  gap: calc(2px * var(--sa-scale));
}

.sa-preset-label {
  font-weight: 700;
  color: var(--sa-text);
}

.sa-preset-desc {
  font-size: var(--sa-font-sm);
  color: var(--sa-muted);
}

.sa-pill {
  flex-shrink: 0;
  padding: calc(4px * var(--sa-scale)) calc(10px * var(--sa-scale));
  border-radius: 999px;
  font-size: calc(11.5px * var(--sa-scale));
  font-weight: 800;
  text-transform: uppercase;
  border: 1.5px solid var(--sa-border);
  background: var(--sa-bg);
  color: var(--sa-muted);
}

.sa-pill.is-on {
  border-color: var(--sa-success);
  background: rgba(34, 197, 94, 0.18);
  color: #86efac;
}

/* Control rows */
.sa-control {
  padding: calc(12px * var(--sa-scale));
  border: 1.5px solid var(--sa-border);
  border-radius: var(--sa-radius);
  background: var(--sa-surface);
  display: flex;
  flex-direction: column;
  gap: calc(10px * var(--sa-scale));
}

.sa-control-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: calc(12px * var(--sa-scale));
}

.sa-label {
  font-weight: 700;
  color: var(--sa-text);
}

.sa-hint {
  font-size: var(--sa-font-sm);
  color: var(--sa-muted);
}

.sa-shortcut-hint {
  margin: 0;
}

kbd {
  padding: calc(1px * var(--sa-scale)) calc(6px * var(--sa-scale));
  border: 1px solid var(--sa-border);
  border-radius: calc(5px * var(--sa-scale));
  background: var(--sa-bg);
  color: var(--sa-text);
  font-family: inherit;
  font-size: var(--sa-font-sm);
  font-weight: 700;
  white-space: nowrap;
}

.sa-value {
  font-weight: 700;
  color: var(--sa-accent);
  white-space: nowrap;
}

/* Scale slider & stepper buttons */
.sa-scale-row {
  display: flex;
  align-items: center;
  gap: calc(8px * var(--sa-scale));
}

.sa-step-btn {
  min-width: calc(40px * var(--sa-scale));
  min-height: calc(40px * var(--sa-scale));
  border: 1.5px solid var(--sa-border);
  border-radius: var(--sa-radius);
  background: var(--sa-bg);
  color: var(--sa-text);
  font-family: inherit;
  font-size: calc(18px * var(--sa-scale));
  font-weight: 700;
  cursor: pointer;
}

.sa-step-btn:hover {
  background: var(--sa-surface-hover);
  border-color: var(--sa-accent);
}

.sa-range {
  flex: 1;
  height: calc(10px * var(--sa-scale));
  accent-color: var(--sa-accent);
  cursor: pointer;
}

/* Switch button */
.sa-switch {
  min-width: calc(74px * var(--sa-scale));
  min-height: calc(40px * var(--sa-scale));
  padding: calc(6px * var(--sa-scale)) calc(12px * var(--sa-scale));
  border: 1.5px solid var(--sa-border);
  border-radius: 999px;
  background: var(--sa-bg);
  color: var(--sa-muted);
  font-family: inherit;
  font-size: var(--sa-font-sm);
  font-weight: 800;
  text-transform: uppercase;
  cursor: pointer;
  flex-shrink: 0;
}

.sa-switch:hover {
  border-color: var(--sa-accent);
}

.sa-switch[aria-checked="true"] {
  border-color: var(--sa-success);
  background: rgba(34, 197, 94, 0.2);
  color: #86efac;
}

/* Position selector grid */
.sa-position-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: calc(8px * var(--sa-scale));
}

.sa-pos-btn {
  min-height: calc(42px * var(--sa-scale));
  padding: calc(8px * var(--sa-scale)) calc(10px * var(--sa-scale));
  border: 1.5px solid var(--sa-border);
  border-radius: var(--sa-radius);
  background: var(--sa-bg);
  color: var(--sa-text);
  font-family: inherit;
  font-size: var(--sa-font-sm);
  font-weight: 600;
  letter-spacing: inherit;
  word-spacing: inherit;
  cursor: pointer;
}

.sa-pos-btn:hover {
  background: var(--sa-surface-hover);
  border-color: var(--sa-accent);
}

.sa-pos-btn[aria-pressed="true"] {
  background: var(--sa-accent-strong);
  border-color: var(--sa-accent);
  color: #ffffff;
}

/* Footer */
.sa-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: calc(10px * var(--sa-scale));
  padding: calc(12px * var(--sa-scale)) calc(16px * var(--sa-scale));
  background: var(--sa-surface);
  border-top: 1px solid var(--sa-border);
}

.sa-reset-btn {
  min-height: calc(40px * var(--sa-scale));
  padding: calc(8px * var(--sa-scale)) calc(12px * var(--sa-scale));
  border: 1.5px solid var(--sa-border);
  border-radius: var(--sa-radius);
  background: var(--sa-bg);
  color: var(--sa-text);
  font-family: inherit;
  font-size: var(--sa-font-sm);
  font-weight: 700;
  cursor: pointer;
}

.sa-reset-btn:hover {
  border-color: var(--sa-danger);
  color: #fecaca;
}

.sa-status {
  font-size: var(--sa-font-sm);
  color: var(--sa-muted);
  text-align: right;
}

/* High-contrast keyboard focus ring (WCAG AAA, colorblind-safe) */
button:focus-visible,
input:focus-visible {
  outline: 3px solid var(--sa-focus);
  outline-offset: 2px;
}
`;
