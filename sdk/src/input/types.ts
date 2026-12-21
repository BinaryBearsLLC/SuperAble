/** One thing the player can do in the game (jump, sprint, move left...), as the game defines it. */
export interface ActionDefinition {
  /** Name for the game's controls screen, e.g. "Sprint" (English: translate it if your game does). */
  label: string;
  /**
   * Default keys, as `KeyboardEvent.code` values (e.g. `["KeyW", "ArrowUp"]`): they name a
   * position on the keyboard, so WASD stays in the same place on every layout.
   */
  defaultKeys: ReadonlyArray<string>;
  /** The game wants this key held (sprint, crouch, aim): the player may make it a toggle. */
  supportsToggle?: boolean | undefined;
  /** The game wants this key pressed again and again: the player may hold it instead. */
  supportsAntiMash?: boolean | undefined;
  /** Presses per second made while the key is held with anti-mashing on (1 to 30, default 8). */
  mashRate?: number | undefined;
  /** Makes the action one direction of an axis, read with `getAxis(name)`. */
  axis?: { readonly name: string; readonly value: -1 | 1 } | undefined;
}

/** An action as a game's controls screen should show it (see `InputModule.getActions`). */
export interface ActionInfo {
  readonly id: string;
  readonly label: string;
  /** Keys that drive the action now (`KeyboardEvent.code`); show them with `getKeyLabel`. */
  readonly keys: ReadonlyArray<string>;
  readonly defaultKeys: ReadonlyArray<string>;
  readonly supportsToggle: boolean;
  /** One press turns the action on, the next turns it off (the player's choice or _One hand_). */
  readonly toggle: boolean;
  readonly supportsAntiMash: boolean;
  /** Holding the key counts as pressing it repeatedly (the player's choice or _One hand_). */
  readonly antiMash: boolean;
}

export interface InputModule {
  /**
   * Tells SuperAble the game's actions and their default keys. From then on SuperAble listens
   * to the keyboard and answers `isActive`/`isTriggered`/`getAxis` with the player's remapping,
   * hold-to-toggle and anti-mashing choices applied. Calling it again replaces the actions.
   */
  defineActions(actions: Readonly<Record<string, ActionDefinition>>): void;
  /** True while the action is on: its key is held, or it was toggled on. */
  isActive(action: string): boolean;
  /**
   * True once for each press of the action: the first call after the press. Read it once per
   * frame. With anti-mashing on, holding the key keeps producing presses.
   */
  isTriggered(action: string): boolean;
  /** Value of an axis in [-1, 1], from the actions that declare it. */
  getAxis(axis: string): number;
  /**
   * Call with `false` while the game takes no gameplay input (menus, pause screen, cutscene):
   * held keys are released and key presses ignored, so nothing fires behind a menu.
   */
  setEnabled(enabled: boolean): void;
  /** The actions, in the order they were defined, with their current keys and options. */
  getActions(): ReadonlyArray<ActionInfo>;
  /**
   * Gives an action new keys. A key can drive only one action: other actions lose it, and
   * their ids are returned so the game can tell the player.
   */
  rebind(action: string, keys: ReadonlyArray<string>): ReadonlyArray<string>;
  /** Puts the default keys back for one action, or for all of them. */
  resetBindings(action?: string): void;
  /**
   * Waits for the next key the player presses and resolves with its `KeyboardEvent.code`, for
   * a "press a key" remapping prompt. The key reaches nothing else. Escape resolves `null`.
   */
  captureKey(): Promise<string | null>;
  /** A name to show for a key, following the player's keyboard layout where the browser knows it. */
  getKeyLabel(code: string): string;
}
