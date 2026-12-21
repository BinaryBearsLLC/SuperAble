/*
 * Captions and sound radar (inside the SDK's Shadow DOM, under the menu's .sa-root, so
 * they follow the player's menu size and readable-font settings).
 */
export const CUE_STYLES = `
.sa-cues {
  position: fixed;
  inset: 0;
  pointer-events: none;
  --sa-cue-danger: #ff6b6b;
  --sa-cue-interaction: #ffd23f;
  --sa-cue-environment: #7cc4ff;
  --sa-cue-dialogue: #e9eaee;
}

.sa-cue-danger {
  --sa-cue: var(--sa-cue-danger);
}

.sa-cue-interaction {
  --sa-cue: var(--sa-cue-interaction);
}

.sa-cue-environment {
  --sa-cue: var(--sa-cue-environment);
}

.sa-cue-dialogue {
  --sa-cue: var(--sa-cue-dialogue);
}

/* ---------- Captions ---------- */

.sa-captions {
  position: fixed;
  bottom: calc(88 * var(--sa-u));
  left: 50%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: calc(6 * var(--sa-u));
  width: max-content;
  max-width: min(calc(760 * var(--sa-u)), calc(100vw - 32px));
  margin: 0;
  padding: 0;
  list-style: none;
  transform: translateX(-50%);
}

.sa-caption {
  display: inline-flex;
  align-items: baseline;
  gap: calc(10 * var(--sa-u));
  max-width: 100%;
  padding: calc(6 * var(--sa-u)) calc(14 * var(--sa-u));
  border-radius: calc(8 * var(--sa-u));
  background: rgba(12, 13, 16, 0.88);
  color: #ffffff;
  font-size: calc(19 * var(--sa-u));
  font-weight: 600;
  line-height: 1.35;
}

.sa-caption-arrow {
  color: var(--sa-cue);
  font-weight: 800;
}

.sa-caption-arrow:empty,
.sa-caption-where:empty {
  display: none;
}

.sa-caption-where {
  color: #c5c9d1;
  font-size: calc(15 * var(--sa-u));
  font-weight: 500;
}

/* ---------- Sound radar ---------- */

.sa-radar {
  position: fixed;
  inset: 0;
}

.sa-marker {
  position: absolute;
  top: 0;
  left: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: calc(4 * var(--sa-u));
}

.sa-marker[hidden] {
  display: none;
}

/* A ring with a chevron pointing from the screen centre towards the sound. */
.sa-marker-pointer {
  position: relative;
  width: calc(40 * var(--sa-u));
  height: calc(40 * var(--sa-u));
  border: calc(3 * var(--sa-u)) solid var(--sa-cue);
  border-radius: 50%;
  background: rgba(12, 13, 16, 0.85);
}

.sa-marker-pointer::before {
  content: "";
  position: absolute;
  top: 50%;
  left: 50%;
  width: calc(11 * var(--sa-u));
  height: calc(11 * var(--sa-u));
  margin: calc(-5.5 * var(--sa-u)) 0 0 calc(-5.5 * var(--sa-u));
  border-top: calc(3.5 * var(--sa-u)) solid var(--sa-cue);
  border-left: calc(3.5 * var(--sa-u)) solid var(--sa-cue);
  transform: rotate(var(--sa-angle, 0rad)) translateY(calc(2 * var(--sa-u))) rotate(45deg);
}

.sa-marker-label {
  padding: calc(2 * var(--sa-u)) calc(8 * var(--sa-u));
  border-radius: calc(6 * var(--sa-u));
  background: rgba(12, 13, 16, 0.85);
  color: #ffffff;
  font-size: calc(13 * var(--sa-u));
  font-weight: 650;
  white-space: nowrap;
}
`;
