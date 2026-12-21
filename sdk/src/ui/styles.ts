/*
 * SuperAble menu styles (scoped inside the Shadow DOM).
 *
 * Design: a calm, dark side sheet (no bright surface pops over the game, which matters
 * for photosensitive players) with one high-visibility signal colour, the yellow of
 * accessibility signage, used only for "on" states and the trigger button.
 * Every size is expressed in --sa-u (one pixel times the player's menu size setting).
 */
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
  color: #f5f6ff !important;
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

button,
input,
output {
  font: inherit;
  letter-spacing: inherit;
  word-spacing: inherit;
  color: inherit;
}

.sa-root {
  --sa-scale: 1;
  --sa-u: calc(1px * var(--sa-scale));
  --sa-ink: #16183a;
  --sa-raised: #212452;
  --sa-line: #3b3f7a;
  --sa-text: #f5f6ff;
  --sa-muted: #c0c3e8;
  --sa-signal: #ffd23f;
  --sa-signal-hover: #ffe17a;
  --sa-signal-ink: #16183a;
  position: fixed;
  inset: 0;
  pointer-events: none;
  font-size: calc(15 * var(--sa-u));
  line-height: 1.45;
  color: var(--sa-text);
}

.sa-root.sa-readable {
  font-family: "Atkinson Hyperlegible", Verdana, Tahoma, "DejaVu Sans", sans-serif;
  letter-spacing: 0.03em;
  word-spacing: 0.12em;
  line-height: 1.6;
}

/* ---------- Trigger button ---------- */

.sa-trigger {
  position: fixed;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: calc(8 * var(--sa-u));
  min-height: calc(48 * var(--sa-u));
  padding: 0 calc(18 * var(--sa-u)) 0 calc(14 * var(--sa-u));
  border: calc(2 * var(--sa-u)) solid var(--sa-signal-ink);
  border-radius: 999px;
  background: var(--sa-signal);
  color: var(--sa-signal-ink);
  font-size: calc(15 * var(--sa-u));
  font-weight: 750;
  cursor: pointer;
  box-shadow: 0 calc(6 * var(--sa-u)) calc(18 * var(--sa-u)) rgba(10, 11, 30, 0.45);
}

.sa-trigger:hover {
  background: var(--sa-signal-hover);
}

.sa-trigger svg {
  width: calc(22 * var(--sa-u));
  height: calc(22 * var(--sa-u));
  flex-shrink: 0;
}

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

/* ---------- Backdrop and side sheet ---------- */

.sa-backdrop {
  position: fixed;
  inset: 0;
  pointer-events: auto;
  display: flex;
  justify-content: flex-end;
  background: rgba(10, 11, 30, 0.6);
}

.sa-backdrop[hidden] {
  display: none;
}

.sa-root.pos-top-left .sa-backdrop,
.sa-root.pos-bottom-left .sa-backdrop {
  justify-content: flex-start;
}

.sa-panel {
  width: min(calc(420 * var(--sa-u)), 100vw);
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--sa-ink);
  border-left: 1px solid var(--sa-line);
  box-shadow: -16px 0 48px rgba(5, 6, 18, 0.55);
  animation: sa-sheet-in-right 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.sa-root.pos-top-left .sa-panel,
.sa-root.pos-bottom-left .sa-panel {
  border-left: 0;
  border-right: 1px solid var(--sa-line);
  box-shadow: 16px 0 48px rgba(5, 6, 18, 0.55);
  animation-name: sa-sheet-in-left;
}

@keyframes sa-sheet-in-right {
  from {
    transform: translateX(24px);
    opacity: 0;
  }
}

@keyframes sa-sheet-in-left {
  from {
    transform: translateX(-24px);
    opacity: 0;
  }
}

/* ---------- Header ---------- */

.sa-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: calc(16 * var(--sa-u));
  padding: calc(24 * var(--sa-u)) calc(24 * var(--sa-u)) calc(20 * var(--sa-u));
}

.sa-title {
  margin: 0;
  font-size: calc(26 * var(--sa-u));
  font-weight: 800;
  line-height: 1.15;
  letter-spacing: -0.01em;
}

.sa-subtitle {
  margin: calc(8 * var(--sa-u)) 0 0;
  color: var(--sa-muted);
  font-size: calc(14 * var(--sa-u));
}

kbd {
  display: inline-block;
  padding: 0 calc(6 * var(--sa-u));
  border: 1px solid var(--sa-line);
  border-bottom-width: calc(2 * var(--sa-u));
  border-radius: calc(6 * var(--sa-u));
  background: var(--sa-raised);
  color: var(--sa-text);
  font: inherit;
  font-weight: 700;
  white-space: nowrap;
}

.sa-icon-btn {
  flex-shrink: 0;
  display: grid;
  place-items: center;
  width: calc(44 * var(--sa-u));
  height: calc(44 * var(--sa-u));
  padding: 0;
  border: calc(1.5 * var(--sa-u)) solid var(--sa-line);
  border-radius: calc(12 * var(--sa-u));
  background: transparent;
  cursor: pointer;
}

.sa-icon-btn:hover {
  background: var(--sa-raised);
  border-color: var(--sa-muted);
}

.sa-icon-btn svg {
  width: calc(20 * var(--sa-u));
  height: calc(20 * var(--sa-u));
}

/* ---------- Body ---------- */

.sa-body {
  container: sa-body / inline-size;
  flex: 1;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: calc(32 * var(--sa-u));
  padding: calc(4 * var(--sa-u)) calc(24 * var(--sa-u)) calc(24 * var(--sa-u));
}

.sa-section-title {
  margin: 0;
  font-size: calc(18 * var(--sa-u));
  font-weight: 750;
  line-height: 1.25;
}

.sa-section-hint {
  margin: calc(4 * var(--sa-u)) 0 0;
  color: var(--sa-muted);
  font-size: calc(14 * var(--sa-u));
}

/* Presets: large tiles, the primary choice */

.sa-presets {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: calc(10 * var(--sa-u));
  margin-top: calc(16 * var(--sa-u));
}

@container sa-body (max-width: 330px) {
  .sa-presets {
    grid-template-columns: 1fr;
  }
}

.sa-preset {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: calc(6 * var(--sa-u));
  min-height: calc(136 * var(--sa-u));
  padding: calc(14 * var(--sa-u));
  border: calc(2 * var(--sa-u)) solid var(--sa-line);
  border-radius: calc(14 * var(--sa-u));
  background: var(--sa-raised);
  text-align: left;
  cursor: pointer;
}

.sa-preset:hover {
  border-color: var(--sa-muted);
}

.sa-preset-name {
  font-size: calc(17 * var(--sa-u));
  font-weight: 750;
  line-height: 1.2;
}

.sa-preset-desc {
  color: var(--sa-muted);
  font-size: calc(13.5 * var(--sa-u));
  line-height: 1.4;
}

.sa-preset-state {
  margin-top: auto;
  padding-top: calc(6 * var(--sa-u));
  display: inline-flex;
  align-items: center;
  gap: calc(8 * var(--sa-u));
  color: var(--sa-muted);
  font-size: calc(13.5 * var(--sa-u));
  font-weight: 700;
}

.sa-check {
  display: grid;
  place-items: center;
  width: calc(22 * var(--sa-u));
  height: calc(22 * var(--sa-u));
  border: calc(2 * var(--sa-u)) solid currentColor;
  border-radius: 50%;
}

.sa-check svg {
  width: 70%;
  height: 70%;
  visibility: hidden;
}

.sa-preset[aria-pressed="true"] {
  background: var(--sa-signal);
  border-color: var(--sa-signal);
  color: var(--sa-signal-ink);
}

.sa-preset[aria-pressed="true"]:hover {
  background: var(--sa-signal-hover);
}

.sa-preset[aria-pressed="true"] .sa-preset-desc,
.sa-preset[aria-pressed="true"] .sa-preset-state {
  color: var(--sa-signal-ink);
}

.sa-preset[aria-pressed="true"] .sa-check {
  border-color: var(--sa-signal-ink);
  background: var(--sa-signal-ink);
  color: var(--sa-signal);
}

.sa-preset[aria-pressed="true"] .sa-check svg {
  visibility: visible;
}

/* Display: a plain list of rows, secondary to the presets */

.sa-rows {
  margin-top: calc(12 * var(--sa-u));
  border-top: 1px solid var(--sa-line);
}

.sa-row {
  display: flex;
  flex-direction: column;
  gap: calc(12 * var(--sa-u));
  padding: calc(16 * var(--sa-u)) 0;
  border-bottom: 1px solid var(--sa-line);
}

.sa-row-inline {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: calc(16 * var(--sa-u));
}

.sa-row-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: calc(12 * var(--sa-u));
}

.sa-row-label {
  font-size: calc(15.5 * var(--sa-u));
  font-weight: 700;
}

.sa-row-hint {
  margin-top: calc(2 * var(--sa-u));
  color: var(--sa-muted);
  font-size: calc(13.5 * var(--sa-u));
}

.sa-row-value {
  font-size: calc(15.5 * var(--sa-u));
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

.sa-stepper {
  display: flex;
  align-items: center;
  gap: calc(12 * var(--sa-u));
}

.sa-step {
  flex-shrink: 0;
  width: calc(44 * var(--sa-u));
  height: calc(44 * var(--sa-u));
  padding: 0;
  border: calc(1.5 * var(--sa-u)) solid var(--sa-line);
  border-radius: calc(12 * var(--sa-u));
  background: transparent;
  font-size: calc(22 * var(--sa-u));
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
}

.sa-step:hover {
  background: var(--sa-raised);
  border-color: var(--sa-muted);
}

.sa-range {
  flex: 1;
  min-width: 0;
  height: calc(28 * var(--sa-u));
  margin: 0;
  accent-color: var(--sa-signal);
  cursor: pointer;
}

.sa-switch {
  position: relative;
  flex-shrink: 0;
  width: calc(56 * var(--sa-u));
  height: calc(32 * var(--sa-u));
  padding: 0;
  border: calc(2 * var(--sa-u)) solid var(--sa-muted);
  border-radius: 999px;
  background: transparent;
  cursor: pointer;
}

.sa-switch-thumb {
  position: absolute;
  top: calc(3 * var(--sa-u));
  left: calc(3 * var(--sa-u));
  width: calc(22 * var(--sa-u));
  height: calc(22 * var(--sa-u));
  border-radius: 50%;
  background: var(--sa-muted);
  transition: transform 140ms ease;
}

.sa-switch[aria-checked="true"] {
  border-color: var(--sa-signal);
  background: var(--sa-signal);
}

.sa-switch[aria-checked="true"] .sa-switch-thumb {
  background: var(--sa-signal-ink);
  transform: translateX(calc(24 * var(--sa-u)));
}

/* Corner picker: a small screen with one button per corner */

.sa-corners {
  position: relative;
  flex-shrink: 0;
  width: calc(132 * var(--sa-u));
  height: calc(96 * var(--sa-u));
  border: calc(2 * var(--sa-u)) solid var(--sa-line);
  border-radius: calc(12 * var(--sa-u));
  background: var(--sa-raised);
}

.sa-corner {
  position: absolute;
  display: grid;
  place-items: center;
  width: calc(44 * var(--sa-u));
  height: calc(44 * var(--sa-u));
  padding: 0;
  border: 0;
  border-radius: calc(10 * var(--sa-u));
  background: transparent;
  cursor: pointer;
}

.sa-corner::after {
  content: "";
  width: calc(16 * var(--sa-u));
  height: calc(16 * var(--sa-u));
  border: calc(2 * var(--sa-u)) solid var(--sa-muted);
  border-radius: calc(5 * var(--sa-u));
}

.sa-corner:hover::after {
  border-color: var(--sa-text);
}

.sa-corner[aria-pressed="true"]::after {
  width: calc(22 * var(--sa-u));
  height: calc(22 * var(--sa-u));
  border-color: var(--sa-signal);
  background: var(--sa-signal);
}

.sa-corner-top-left {
  top: 0;
  left: 0;
}

.sa-corner-top-right {
  top: 0;
  right: 0;
}

.sa-corner-bottom-left {
  bottom: 0;
  left: 0;
}

.sa-corner-bottom-right {
  bottom: 0;
  right: 0;
}

.sa-meta {
  margin: auto 0 0;
  color: var(--sa-muted);
  font-size: calc(12.5 * var(--sa-u));
}

/* ---------- Footer ---------- */

.sa-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: calc(12 * var(--sa-u));
  padding: calc(14 * var(--sa-u)) calc(24 * var(--sa-u));
  border-top: 1px solid var(--sa-line);
}

.sa-reset {
  flex-shrink: 0;
  min-height: calc(44 * var(--sa-u));
  padding: 0 calc(16 * var(--sa-u));
  border: calc(1.5 * var(--sa-u)) solid var(--sa-line);
  border-radius: calc(12 * var(--sa-u));
  background: transparent;
  font-size: calc(14 * var(--sa-u));
  font-weight: 700;
  cursor: pointer;
}

.sa-reset:hover {
  border-color: var(--sa-muted);
  background: var(--sa-raised);
}

.sa-status {
  margin: 0;
  color: var(--sa-muted);
  font-size: calc(13.5 * var(--sa-u));
  text-align: right;
}

/* ---------- Focus and motion ---------- */

button:focus-visible,
input:focus-visible {
  outline: calc(3 * var(--sa-u)) solid #ffffff;
  outline-offset: calc(3 * var(--sa-u));
}

.sa-corner:focus-visible {
  outline-offset: calc(-3 * var(--sa-u));
}

/* Trigger sits over unknown game art: a white + ink double ring shows on any background. */
.sa-trigger:focus-visible {
  outline: calc(3 * var(--sa-u)) solid var(--sa-signal-ink);
  outline-offset: calc(3 * var(--sa-u));
  box-shadow: 0 0 0 calc(6 * var(--sa-u)) #ffffff;
}

.sa-root.sa-reduce-motion *,
.sa-root.sa-reduce-motion *::before,
.sa-root.sa-reduce-motion *::after {
  animation: none !important;
  transition: none !important;
}

@media (prefers-reduced-motion: reduce) {
  .sa-panel,
  .sa-switch-thumb {
    animation: none;
    transition: none;
  }
}
`;
