/*
 * SuperAble menu styles (scoped inside the Shadow DOM).
 *
 * Design: a compact settings panel that opens in the trigger's corner, laid out like a
 * console or OS settings screen: grouped rows, one big switch per row. Neutral graphite
 * (no bright surface pops over the game, which matters for photosensitive players) and a
 * single signal colour, the yellow of accessibility signage, used only for "on" states
 * and the trigger badge. Every size is expressed in --sa-u (one pixel times the player's
 * menu size setting).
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
  color: #f3f4f6 !important;
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

button,
input,
label {
  font: inherit;
  letter-spacing: inherit;
  word-spacing: inherit;
  color: inherit;
}

h2,
h3,
p {
  margin: 0;
}

.sa-root {
  --sa-scale: 1;
  --sa-u: calc(1px * var(--sa-scale));
  --sa-bg: #17191d;
  --sa-surface: #22252b;
  --sa-hover: #2b2f36;
  --sa-line: #353941;
  --sa-text: #f3f4f6;
  --sa-muted: #a9afba;
  --sa-control: #8b919c;
  --sa-signal: #ffd23f;
  --sa-signal-ink: #17191d;
  position: fixed;
  inset: 0;
  pointer-events: none;
  font-size: calc(15 * var(--sa-u));
  line-height: 1.4;
  color: var(--sa-text);
}

.sa-root.sa-readable {
  font-family: "Atkinson Hyperlegible", Verdana, Tahoma, "DejaVu Sans", sans-serif;
  letter-spacing: 0.03em;
  word-spacing: 0.12em;
  line-height: 1.55;
}

.sa-sr-only,
.sa-native {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
  opacity: 0;
}

/* ---------- Trigger button ---------- */

.sa-trigger {
  position: fixed;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: calc(10 * var(--sa-u));
  min-height: calc(48 * var(--sa-u));
  padding: calc(6 * var(--sa-u)) calc(18 * var(--sa-u)) calc(6 * var(--sa-u)) calc(6 * var(--sa-u));
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 999px;
  background: var(--sa-bg);
  color: var(--sa-text);
  font-size: calc(15 * var(--sa-u));
  font-weight: 650;
  cursor: pointer;
  box-shadow: 0 calc(6 * var(--sa-u)) calc(20 * var(--sa-u)) rgba(0, 0, 0, 0.4);
}

.sa-trigger:hover {
  background: var(--sa-surface);
}

.sa-trigger-icon {
  display: grid;
  place-items: center;
  width: calc(36 * var(--sa-u));
  height: calc(36 * var(--sa-u));
  border-radius: 50%;
  background: var(--sa-signal);
  color: var(--sa-signal-ink);
}

.sa-trigger svg {
  width: calc(22 * var(--sa-u));
  height: calc(22 * var(--sa-u));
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

/* ---------- Backdrop and panel ---------- */

.sa-backdrop {
  position: fixed;
  inset: 0;
  pointer-events: auto;
  background: rgba(0, 0, 0, 0.45);
}

.sa-backdrop[hidden] {
  display: none;
}

.sa-panel {
  position: fixed;
  display: flex;
  flex-direction: column;
  width: min(calc(400 * var(--sa-u)), calc(100vw - 24px));
  max-height: calc(100vh - 24px);
  max-height: calc(100dvh - 24px);
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: calc(16 * var(--sa-u));
  background: var(--sa-bg);
  box-shadow: 0 calc(24 * var(--sa-u)) calc(64 * var(--sa-u)) rgba(0, 0, 0, 0.55);
  animation: sa-open 160ms ease-out;
}

.sa-root.pos-top-left .sa-panel {
  top: 12px;
  left: 12px;
}

.sa-root.pos-top-right .sa-panel {
  top: 12px;
  right: 12px;
}

.sa-root.pos-bottom-left .sa-panel {
  bottom: 12px;
  left: 12px;
}

.sa-root.pos-bottom-right .sa-panel {
  bottom: 12px;
  right: 12px;
}

@keyframes sa-open {
  from {
    opacity: 0;
    transform: translateY(calc(8 * var(--sa-u)));
  }
}

/* ---------- Header ---------- */

.sa-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: calc(12 * var(--sa-u));
  padding: calc(18 * var(--sa-u)) calc(14 * var(--sa-u)) calc(4 * var(--sa-u)) calc(20 * var(--sa-u));
}

.sa-title {
  font-size: calc(21 * var(--sa-u));
  font-weight: 700;
  line-height: 1.2;
}

.sa-subtitle {
  margin-top: calc(6 * var(--sa-u));
  color: var(--sa-muted);
  font-size: calc(13 * var(--sa-u));
}

.sa-subtitle kbd {
  display: inline-block;
  margin-right: calc(2 * var(--sa-u));
  padding: 0 calc(6 * var(--sa-u));
  border: 1px solid var(--sa-line);
  border-bottom-width: calc(2 * var(--sa-u));
  border-radius: calc(5 * var(--sa-u));
  background: var(--sa-surface);
  color: var(--sa-text);
  font: inherit;
  font-weight: 650;
}

.sa-icon-btn {
  display: grid;
  flex: none;
  place-items: center;
  width: calc(44 * var(--sa-u));
  height: calc(44 * var(--sa-u));
  padding: 0;
  border: 0;
  border-radius: calc(10 * var(--sa-u));
  background: transparent;
  color: var(--sa-muted);
  cursor: pointer;
}

.sa-icon-btn:hover {
  background: var(--sa-hover);
  color: var(--sa-text);
}

.sa-icon-btn svg {
  width: calc(20 * var(--sa-u));
  height: calc(20 * var(--sa-u));
}

/* ---------- Body: sections of grouped rows ---------- */

.sa-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 0 calc(12 * var(--sa-u)) calc(12 * var(--sa-u));
}

.sa-section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0 calc(12 * var(--sa-u));
  padding: calc(18 * var(--sa-u)) calc(8 * var(--sa-u)) calc(8 * var(--sa-u));
}

.sa-section-title {
  font-size: calc(15 * var(--sa-u));
  font-weight: 700;
}

.sa-section-hint {
  color: var(--sa-muted);
  font-size: calc(13 * var(--sa-u));
}

.sa-group {
  overflow: hidden;
  border-radius: calc(12 * var(--sa-u));
  background: var(--sa-surface);
}

.sa-field-text {
  display: flex;
  flex-direction: column;
  gap: calc(2 * var(--sa-u));
  min-width: 0;
}

.sa-field-name {
  font-weight: 650;
}

.sa-field-hint {
  color: var(--sa-muted);
  font-size: calc(13 * var(--sa-u));
  line-height: 1.35;
}

/* A whole row is one switch: the biggest possible target. */
.sa-switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: calc(16 * var(--sa-u));
  width: 100%;
  min-height: calc(64 * var(--sa-u));
  padding: calc(12 * var(--sa-u)) calc(14 * var(--sa-u));
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.sa-switch-row:hover {
  background: var(--sa-hover);
}

/* Off: outlined track, grey knob on the left. On: filled yellow, dark knob on the right. */
.sa-switch {
  position: relative;
  flex: none;
  width: calc(48 * var(--sa-u));
  height: calc(28 * var(--sa-u));
  border: calc(2 * var(--sa-u)) solid var(--sa-control);
  border-radius: 999px;
  transition:
    background-color 120ms ease,
    border-color 120ms ease;
}

.sa-switch::after {
  content: "";
  position: absolute;
  top: calc(3 * var(--sa-u));
  left: calc(3 * var(--sa-u));
  width: calc(18 * var(--sa-u));
  height: calc(18 * var(--sa-u));
  border-radius: 50%;
  background: var(--sa-control);
  transition: transform 120ms ease;
}

.sa-switch-row[aria-checked="true"] .sa-switch {
  border-color: var(--sa-signal);
  background: var(--sa-signal);
}

.sa-switch-row[aria-checked="true"] .sa-switch::after {
  background: var(--sa-signal-ink);
  transform: translateX(calc(20 * var(--sa-u)));
}

/* Not delivered by the SDK yet: greyed out, with a "Coming soon" tag. */
.sa-name-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: calc(4 * var(--sa-u)) calc(8 * var(--sa-u));
}

.sa-soon {
  padding: 0 calc(7 * var(--sa-u));
  border: 1px solid var(--sa-line);
  border-radius: 999px;
  color: var(--sa-muted);
  font-size: calc(12 * var(--sa-u));
  font-weight: 650;
  line-height: 1.6;
}

.sa-switch-row:disabled {
  cursor: not-allowed;
}

.sa-switch-row:disabled:hover {
  background: transparent;
}

.sa-switch-row:disabled .sa-field-name {
  color: var(--sa-muted);
}

.sa-switch-row:disabled .sa-switch {
  border-style: dashed;
  opacity: 0.55;
}

/* Rows that hold their own controls */
.sa-field {
  display: flex;
  flex-direction: column;
  gap: calc(10 * var(--sa-u));
  padding: calc(14 * var(--sa-u));
}

.sa-field-inline {
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
}

.sa-field-inline .sa-field-text {
  flex: 1 1 calc(150 * var(--sa-u));
}

/* Volume sliders: label and value on one line, a thick track with a big thumb below. */
.sa-field-slider {
  gap: calc(8 * var(--sa-u));
}

.sa-field-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: calc(12 * var(--sa-u));
}

.sa-field-value {
  color: var(--sa-muted);
  font-variant-numeric: tabular-nums;
}

.sa-range {
  width: 100%;
  height: calc(32 * var(--sa-u));
  margin: 0;
  background: transparent;
  cursor: pointer;
  appearance: none;
}

.sa-range::-webkit-slider-runnable-track {
  height: calc(8 * var(--sa-u));
  border-radius: 999px;
  background: linear-gradient(
    to right,
    var(--sa-signal) var(--sa-fill, 0%),
    var(--sa-line) var(--sa-fill, 0%)
  );
}

.sa-range::-moz-range-track {
  height: calc(8 * var(--sa-u));
  border-radius: 999px;
  background: var(--sa-line);
}

.sa-range::-moz-range-progress {
  height: calc(8 * var(--sa-u));
  border-radius: 999px;
  background: var(--sa-signal);
}

.sa-range::-webkit-slider-thumb {
  width: calc(26 * var(--sa-u));
  height: calc(26 * var(--sa-u));
  margin-top: calc(-9 * var(--sa-u));
  border: calc(3 * var(--sa-u)) solid var(--sa-bg);
  border-radius: 50%;
  background: var(--sa-signal);
  appearance: none;
}

.sa-range::-moz-range-thumb {
  width: calc(20 * var(--sa-u));
  height: calc(20 * var(--sa-u));
  border: calc(3 * var(--sa-u)) solid var(--sa-bg);
  border-radius: 50%;
  background: var(--sa-signal);
}

/* Dividers between the rows of a group (after the row rules, so they win). */
.sa-group > :not(:first-child) {
  border-top: 1px solid var(--sa-line);
}

/* Menu size: segmented choice */
.sa-segments {
  display: flex;
  flex-wrap: wrap;
  gap: calc(6 * var(--sa-u));
}

/* One row of equal choices; wraps only when a huge menu size meets a narrow screen. */
.sa-segment {
  position: relative;
  display: block;
  flex: 1 1 0;
  min-width: calc(56 * var(--sa-u));
  cursor: pointer;
}

.sa-segment-face {
  display: grid;
  place-items: center;
  min-height: calc(44 * var(--sa-u));
  border: 1px solid var(--sa-line);
  border-radius: calc(10 * var(--sa-u));
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.sa-segment:hover .sa-segment-face {
  background: var(--sa-hover);
}

.sa-native:checked + .sa-segment-face {
  border-color: var(--sa-signal);
  background: var(--sa-signal);
  color: var(--sa-signal-ink);
  font-weight: 750;
}

/* Button position: a small screen with one target per corner */
.sa-corners {
  position: relative;
  flex: none;
  width: calc(128 * var(--sa-u));
  height: calc(88 * var(--sa-u));
  border: calc(2 * var(--sa-u)) solid var(--sa-control);
  border-radius: calc(10 * var(--sa-u));
}

.sa-corner {
  position: absolute;
  display: grid;
  place-items: center;
  width: calc(44 * var(--sa-u));
  height: calc(44 * var(--sa-u));
  cursor: pointer;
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

.sa-corner-mark {
  width: calc(18 * var(--sa-u));
  height: calc(18 * var(--sa-u));
  border: calc(2 * var(--sa-u)) solid var(--sa-control);
  border-radius: calc(5 * var(--sa-u));
}

.sa-corner:hover .sa-corner-mark {
  border-color: var(--sa-text);
}

.sa-native:checked + .sa-corner-mark {
  width: calc(24 * var(--sa-u));
  height: calc(24 * var(--sa-u));
  border-color: var(--sa-signal);
  background: var(--sa-signal);
}

/* ---------- Footer ---------- */

.sa-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: calc(12 * var(--sa-u));
  padding: calc(8 * var(--sa-u)) calc(12 * var(--sa-u));
  border-top: 1px solid var(--sa-line);
}

.sa-text-btn {
  min-height: calc(44 * var(--sa-u));
  padding: 0 calc(10 * var(--sa-u));
  border: 0;
  border-radius: calc(10 * var(--sa-u));
  background: transparent;
  font-weight: 650;
  cursor: pointer;
}

.sa-text-btn:hover {
  background: var(--sa-hover);
}

.sa-meta {
  padding-right: calc(8 * var(--sa-u));
  color: var(--sa-muted);
  font-size: calc(13 * var(--sa-u));
}

/* ---------- Focus ---------- */

:focus {
  outline: none;
}

.sa-icon-btn:focus-visible,
.sa-text-btn:focus-visible,
.sa-native:focus-visible + .sa-segment-face {
  outline: calc(3 * var(--sa-u)) solid #ffffff;
  outline-offset: calc(2 * var(--sa-u));
}

.sa-switch-row:focus-visible {
  outline: calc(3 * var(--sa-u)) solid #ffffff;
  outline-offset: calc(-3 * var(--sa-u));
}

.sa-range:focus-visible {
  outline: calc(3 * var(--sa-u)) solid #ffffff;
  outline-offset: calc(2 * var(--sa-u));
  border-radius: calc(8 * var(--sa-u));
}

.sa-native:focus-visible + .sa-corner-mark {
  outline: calc(3 * var(--sa-u)) solid #ffffff;
  outline-offset: calc(3 * var(--sa-u));
}

/* Trigger sits over unknown game art: a white + dark double ring shows on any background. */
.sa-trigger:focus-visible {
  outline: calc(3 * var(--sa-u)) solid #ffffff;
  outline-offset: calc(2 * var(--sa-u));
  box-shadow: 0 0 0 calc(8 * var(--sa-u)) var(--sa-bg);
}

/* ---------- Motion ---------- */

.sa-root.sa-reduce-motion *,
.sa-root.sa-reduce-motion *::before,
.sa-root.sa-reduce-motion *::after {
  animation: none !important;
  transition: none !important;
}

@media (prefers-reduced-motion: reduce) {
  .sa-panel,
  .sa-switch,
  .sa-switch::after {
    animation: none;
    transition: none;
  }
}
`;
