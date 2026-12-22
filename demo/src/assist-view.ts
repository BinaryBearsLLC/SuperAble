import type { ActionInfo, SuperAble } from "superable";

/**
 * The game's own on-screen help for players who cannot press its keys, drawn from SuperAble's
 * data: `getOnScreenActions()` says which actions to offer as buttons and which one the
 * one-switch scan has lit, `isActive()` what is on, `getDwell()` which control an eye-gaze
 * pointer is about to click, and `getMenuScan()` which control of the open menu the scan has
 * lit. A click on a button goes back to SuperAble with
 * `activate()`. SuperAble holds the rules (scan timing, dwell time); the look is this game's.
 */
const FRAME_GAP = 8;
/** The bar that fills up is under the control, as in style.css. */
const BAR_HEIGHT = 10;

export function createAssistView(a11y: SuperAble): () => void {
  const bar = document.getElementById("action-bar");
  const dwell = document.getElementById("dwell");
  if (!bar || !dwell) {
    throw new Error("[Demo] Missing #action-bar or #dwell in index.html");
  }

  let shown: ReadonlyArray<ActionInfo> | null = null;
  let buttons: HTMLButtonElement[] = [];

  const build = (actions: ReadonlyArray<ActionInfo>): void => {
    buttons = actions.map((action) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "action-button";
      const name = document.createElement("span");
      name.className = "action-name";
      name.textContent = action.label;
      // "On" is written out, so a switched-on action is never shown by colour alone.
      const state = document.createElement("span");
      state.className = "action-state";
      state.textContent = "On";
      const timer = document.createElement("span");
      timer.className = "action-timer";
      button.append(name, state, timer);
      button.addEventListener("click", () => {
        a11y.input.activate(action.id);
      });
      return button;
    });
    bar.replaceChildren(...buttons);
  };

  return (): void => {
    const screen = a11y.input.getOnScreenActions();
    // Nothing to offer while a menu is open: its own controls are the ones to use.
    const hasActions = screen !== null && screen.actions.length > 0;
    bar.hidden = !hasActions;
    document.body.classList.toggle("has-action-bar", hasActions);
    if (screen) {
      // SuperAble returns the same list until the actions on offer change.
      if (screen.actions !== shown) {
        shown = screen.actions;
        build(shown);
      }
      buttons.forEach((button, index) => {
        const lit = index === screen.scanIndex;
        const on = a11y.input.isActive(screen.actions[index]?.id ?? "");
        button.classList.toggle("is-lit", lit);
        button.classList.toggle("is-on", on);
        button.setAttribute("aria-pressed", String(on));
        button.style.setProperty("--scan", lit ? screen.scanProgress.toFixed(3) : "0");
      });
    } else {
      shown = null;
    }

    const resting = a11y.input.getDwell() ?? a11y.input.getMenuScan();
    dwell.hidden = resting === null;
    if (resting) {
      // A frame around the control, with a little room so it covers none of its text.
      const rect = resting.target.getBoundingClientRect();
      dwell.style.transform = `translate(${rect.left - FRAME_GAP}px, ${rect.top - FRAME_GAP}px)`;
      dwell.style.width = `${rect.width + 2 * FRAME_GAP}px`;
      dwell.style.height = `${rect.height + 2 * FRAME_GAP + BAR_HEIGHT}px`;
      dwell.style.setProperty("--dwell", resting.progress.toFixed(3));
    }
  };
}
