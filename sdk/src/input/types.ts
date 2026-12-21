/** One thing the player can do in the game (jump, sprint, move left...), as the game defines it. */
export interface ActionDefinition {
  /** Name for the game's controls screen, e.g. "Sprint" (English: translate it if your game does). */
  label: string;
  /**
   * Default keys, as `KeyboardEvent.code` values (e.g. `["KeyW", "ArrowUp"]`): they name a
   * position on the keyboard, so WASD stays in the same place on every layout. Gamepad inputs
   * go in the same list: `"GamepadButton0"` (a button, by its Gamepad API index) and
   * `"GamepadAxis0+"` / `"GamepadAxis0-"` (one direction of a stick axis). So do head movements
   * for webcam head-tracking: `"HeadYaw+"` / `"HeadYaw-"` (turn right / left), `"HeadPitch+"` /
   * `"HeadPitch-"` (up / down), `"HeadRoll+"` / `"HeadRoll-"` (tilt right / left).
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
  /**
   * When the action can be used, e.g. `"game"` or `"menu"`: it only works while that is the
   * current context (`setContext`). An action without one always works.
   */
  context?: string | undefined;
  /**
   * `false` keeps the action off the screen for players who cannot press its key (one-switch
   * scanning, eye gaze): see `getOnScreenActions`. Default `true`.
   */
  onScreen?: boolean | undefined;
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
  /** The context the action belongs to, or null when it always works. */
  readonly context: string | null;
  /** Offered on screen to one-switch and eye-gaze players (see `getOnScreenActions`). */
  readonly onScreen: boolean;
}

/**
 * The actions to put on screen for players who cannot press the keys: one-switch scanning
 * lights them up one after the other, eye-gaze players click them (see `getOnScreenActions`).
 */
export interface OnScreenActions {
  /** The actions to show, in order: those usable now, minus the ones defined `onScreen: false`. */
  readonly actions: ReadonlyArray<ActionInfo>;
  /** One-switch scanning: index in `actions` of the one the switch picks now; -1 when off. */
  readonly scanIndex: number;
  /** One-switch scanning: how long the current action has been lit, from 0 to 1 (it moves on at 1). */
  readonly scanProgress: number;
}

/** Eye-gaze mode: the control the pointer is resting on, and how close it is to being clicked. */
export interface DwellState {
  readonly target: Element;
  /** From 0 to 1: at 1 the control is clicked. */
  readonly progress: number;
}

/**
 * Where webcam head-tracking stands: `off` (the player has not turned it on), `starting`
 * (asking for the camera, downloading the face tracker), `on`, `denied` (the player or the
 * browser refused the camera), `no-camera` (none found, or the page may not use one), `error`
 * (the face tracker could not be loaded or started).
 */
export type HeadTrackingStatus = "off" | "starting" | "on" | "denied" | "no-camera" | "error";

/** Webcam head-tracking as the game should show it (see `InputModule.getHeadTracking`). */
export interface HeadTrackingState {
  readonly status: HeadTrackingStatus;
  /** A face is in view right now. When false, the head counts as in its neutral pose. */
  readonly faceVisible: boolean;
  /** Turned right (positive) or left, from -1 to 1 of the full range, from the neutral pose. */
  readonly yaw: number;
  /** Up (positive) or down, from -1 to 1. */
  readonly pitch: number;
  /** Tilted towards the right shoulder (positive) or the left, from -1 to 1. */
  readonly roll: number;
  /** The camera picture, to show the player a preview (mirror it); null unless the camera is open. */
  readonly stream: MediaStream | null;
}

/** Where webcam head-tracking loads its files from (see `SuperAbleOptions.headTracking`). */
export interface HeadTrackingOptions {
  /** Folder serving the `wasm` files of `@mediapipe/tasks-vision`. Default: the jsDelivr CDN. */
  wasmUrl?: string | undefined;
  /** URL of MediaPipe's `face_landmarker.task` model. Default: Google's public model storage. */
  modelUrl?: string | undefined;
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
   * Tells SuperAble which part of the game the player is in (e.g. `"game"`, `"menu"`): only
   * the actions of that context, and those without one, work. `null` (the default) makes every
   * action work.
   */
  setContext(context: string | null): void;
  /**
   * Gives an action new keys, device by device: `rebind("jump", ["KeyJ"])` changes the keyboard
   * key and leaves the gamepad button alone; an empty list removes every key. A key can drive
   * only one action at a time: other actions lose it, and their ids are returned so the game
   * can tell the player.
   */
  rebind(action: string, keys: ReadonlyArray<string>): ReadonlyArray<string>;
  /** Puts the default keys back for one action, or for all of them. */
  resetBindings(action?: string): void;
  /**
   * Waits for the next key or gamepad input the player presses and resolves with its code, for
   * a "press a key" remapping prompt. The key reaches nothing else. Escape resolves `null`.
   */
  captureKey(): Promise<string | null>;
  /** A name to show for a key, following the player's keyboard layout where the browser knows it. */
  getKeyLabel(code: string): string;
  /**
   * Does with one click what the action's key does: a short press, or on/off for actions that
   * are held, mashed or part of an axis. For the game's on-screen buttons; one-switch scanning
   * uses it too.
   */
  activate(action: string): void;
  /**
   * The actions to draw on screen while the player uses one-switch scanning or eye-gaze mode,
   * or `null` when neither is on. Call it every frame: highlight `actions[scanIndex]`, show
   * what is on with `isActive`, and call `activate` when a button is clicked.
   */
  getOnScreenActions(): OnScreenActions | null;
  /** False in eye-gaze mode: do not lock the mouse pointer, turn the camera with `getEdgeLook`. */
  isPointerLockAllowed(): boolean;
  /**
   * Eye-gaze mode: how fast to turn the camera, from where the pointer is. `x` is positive to
   * the right, `y` positive upwards, both from -1 to 1; zero away from the edges of the game
   * canvas, over the game's own buttons, and when the mode is off.
   */
  getEdgeLook(): { readonly x: number; readonly y: number };
  /**
   * Eye-gaze mode: the control the pointer is resting on and its progress towards a click
   * (SuperAble clicks it at 1), for the game to draw. `null` when there is none.
   */
  getDwell(): DwellState | null;
  /**
   * Webcam head-tracking (the player turns it on with `input.webcamHeadTrackingEnabled`): its
   * status, whether a face is in view, the head's position and the camera stream for a preview.
   * The same object comes back until something changes.
   */
  getHeadTracking(): HeadTrackingState;
  /** Makes the pose the player holds now the neutral one ("looking straight ahead"). */
  calibrateHead(): void;
}
