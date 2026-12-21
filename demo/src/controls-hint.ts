import type { ActionInfo, SuperAble } from "superable";

/**
 * Shows the game's current controls (panel hint and in-game push prompt). The keys and the
 * options come from SuperAble, so the text follows the player's remapping, hold-to-toggle and
 * anti-mashing choices.
 */

function kbd(text: string): HTMLElement {
  const node = document.createElement("kbd");
  node.textContent = text;
  return node;
}

export function mountControlsHint(a11y: SuperAble): void {
  const hint = document.getElementById("controls-hint");
  const pushLabel = document.getElementById("push-label");
  if (!hint || !pushLabel) {
    throw new Error("[Demo] Missing #controls-hint or #push-label in index.html");
  }

  const keysOf = (action: ActionInfo | undefined): HTMLElement[] =>
    action && action.keys.length > 0
      ? action.keys.slice(0, 1).map((code) => kbd(a11y.input.getKeyLabel(code)))
      : [kbd("no key")];

  const render = (): void => {
    const actions = new Map(a11y.input.getActions().map((action) => [action.id, action]));
    const sprint = actions.get("sprint");
    const push = actions.get("push");
    hint.replaceChildren(
      a11y.input.isPointerLockAllowed()
        ? "Play locks the mouse. "
        : "Move the pointer to the screen edges to look around. ",
      ...["forward", "left", "back", "right"].flatMap((id) => keysOf(actions.get(id))),
      " move, ",
      ...keysOf(sprint),
      sprint?.toggle ? " sprint (press once), " : " sprint (hold), ",
      ...keysOf(actions.get("jump")),
      " jump, ",
      ...keysOf(push),
      push?.antiMash ? " push the enemy back (hold), " : " push the enemy back (press fast), ",
      kbd("Esc"),
      " comes back here. A gamepad works too."
    );
    pushLabel.replaceChildren(
      ...keysOf(push),
      push?.antiMash ? " Hold to push the enemy back" : " Press fast to push the enemy back"
    );
  };

  render();
  a11y.subscribe(render);
}
