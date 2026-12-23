import type { ConfigStore } from "../core/store.js";
import type { A11yConfig, DeepReadonly } from "../core/types.js";
import { isButton, CONTROLS, isOwnKey, isTextField, usesKey } from "./controls.js";
import {
  getGamepads,
  isGamepadCode,
  PRESS_AT,
  readGamepadValue,
  readPressed,
  RELEASE_AT,
} from "./gamepad.js";
import { GazePointer } from "./gaze.js";
import { describeKey, isKnownCode } from "./keys.js";
import type { KeyboardLayout } from "./keys.js";
import { MenuNavigator } from "./menu.js";
import { isMouseCode, readMouseButtons } from "./mouse.js";
import type {
  ActionDefinition,
  ActionInfo,
  DwellState,
  HeadTrackingOptions,
  HeadTrackingState,
  InputModule,
  OnScreenActions,
} from "./types.js";
import { HeadTracker, isHeadCode } from "./webcam/head-tracker.js";

/**
 * A press nobody read is dropped, so it never fires late: once it is this old (ms) and the page
 * drew a few frames without the game asking for it. The frames tell a game that is not reading
 * input (a cutscene) from one that stutters: a slow frame must not cost the player a press.
 */
const PRESS_TTL_MS = 500;
const PRESS_TTL_FRAMES = 3;
/** Whatever the frames say, a press never counts after this time (ms). */
const PRESS_LIMIT_MS = 5000;
const DEFAULT_MASH_RATE = 8;
/** Presses of a mashed action that wait to be read, at most: a game that lags stays playable. */
const MAX_PRESSES = 5;
/** How long an action stays on after `activate()` when it is a press, not a hold (ms). */
const TAP_MS = 150;
/** Gamepads are read at most once per this time, whatever the number of questions (ms). */
const POLL_EVERY_MS = 1;
/** While waiting for a new key, gamepads are checked this often (ms). */
const CAPTURE_POLL_MS = 50;
/** Keys that scroll the page, move the focus or open the search bar unless the game says no. */
const PAGE_KEYS: ReadonlySet<string> = new Set([
  "Space",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  "Slash",
  "Quote",
  "Tab",
]);
const MOUSE_EVENTS = ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const;
/** What the browser does with the other mouse buttons: its menu, scrolling, page back. */
const MOUSE_DEFAULTS = ["mousedown", "mouseup", "click", "auxclick", "contextmenu"] as const;
const NO_ACTIONS: ReadonlyArray<ActionInfo> = Object.freeze([]);

interface ActionState {
  readonly id: string;
  readonly label: string;
  readonly defaultKeys: ReadonlyArray<string>;
  readonly supportsToggle: boolean;
  readonly supportsAntiMash: boolean;
  /** Time between the presses made while the key is held with anti-mashing on (ms). */
  readonly mashIntervalMs: number;
  readonly axis: ActionDefinition["axis"];
  /** Where the action works; empty: everywhere. */
  readonly contexts: ReadonlyArray<string>;
  readonly onScreen: boolean | (() => boolean);
  /** Keys of this action that are down right now. */
  readonly held: Set<string>;
  /** Hold-to-toggle: whether the action is switched on. */
  toggled: boolean;
  /** Switched on by `activate()` (on-screen button, one-switch scanning). */
  latched: boolean;
  /** `activate()` on a press action keeps it on until this time. */
  tapUntil: number;
  /** When the last unread press happened, or null. */
  pressedAt: number | null;
  /** Presses not read yet: more than one only for an action that is mashed. */
  presses: number;
  /** Frames the page drew since that press. */
  framesSincePress: number;
  /** Clock of the presses made by holding the key (anti-mashing). */
  repeatAt: number;
}

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function isStringArray(value: unknown): value is ReadonlyArray<string> {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function unique(keys: ReadonlyArray<string>): string[] {
  return [...new Set(keys.filter((key) => key !== ""))];
}

/** Keys are rebound device by device: an action's keyboard key, gamepad button, head movement. */
function deviceOf(code: string): "gamepad" | "head" | "keyboard" {
  return isGamepadCode(code) ? "gamepad" : isHeadCode(code) ? "head" : "keyboard";
}

/** Sticks and the head: pushed by any amount, and let go by themselves. */
function isAnalog(code: string): boolean {
  return code.startsWith("GamepadAxis") || isHeadCode(code);
}

/** What the event really happened on, also inside a shadow tree. */
function targetOf(event: Event): Element | null {
  const target = event.composedPath()[0] ?? event.target;
  return typeof Element !== "undefined" && target instanceof Element ? target : null;
}

/**
 * Keyboard and gamepad input as game actions, with the player's remapping, hold-to-toggle and
 * anti-mashing choices applied, plus one-switch scanning and eye-gaze mode. It listens to the
 * keyboard only once the game has defined its actions, reads gamepads only when the game asks
 * for input, follows the pointer only in eye-gaze mode, and draws nothing: the game builds its
 * own controls screen and on-screen buttons from `getActions` and `getOnScreenActions`.
 */
export class InputAdapter implements InputModule {
  private readonly actions = new Map<string, ActionState>();
  /** Key code -> actions it drives, for the current bindings. */
  private keyMap = new Map<string, ActionState[]>();
  private infos: ReadonlyArray<ActionInfo> | null = null;
  private config: DeepReadonly<A11yConfig>;
  private readonly unsubscribe: () => void;
  private enabled = true;
  private context: string | null = null;
  /** The context before this one, and what was on in it, for when the player goes straight back. */
  private left: {
    readonly context: string | null;
    readonly toggled: Set<string>;
    readonly latched: Set<string>;
  } | null = null;
  private listening = false;
  /** Gamepad inputs and head movements that are pressed, as of the last reading. */
  private padPressed = new Set<string>();
  /** How far each bound gamepad input or head movement is pushed (0 to 1), as of the last reading. */
  private readonly padValues = new Map<string, number>();
  private polledAt = Number.NEGATIVE_INFINITY;
  private captureTimer: ReturnType<typeof setInterval> | null = null;
  private onScreen: ReadonlyArray<ActionInfo> | null = null;
  /** Enter is down since a menu was open: it may have closed the menu. */
  private heldInMenu = false;
  /** Some action is only on screen while the game says so. */
  private hasConditions = false;
  /** One-switch scanning: when the first action was (or would have been) lit. */
  private scanStartedAt = 0;
  /** One-switch scanning: the action the game shows as lit, since when, and the one before it. */
  private lit: { id: string; index: number; since: number; before: string } | null = null;
  private readonly gaze: GazePointer;
  private readonly menu: MenuNavigator;
  private readonly head: HeadTracker;
  private layout: KeyboardLayout | null = null;
  private layoutRequested = false;
  private capture: ((code: string | null) => void) | null = null;
  /** Key whose repeats and release must not reach the page: SuperAble used its press. */
  private swallowKeyUp: string | null = null;
  private readonly warned = new Set<string>();
  private countingFrames = false;
  /** Keys and mouse buttons that are down and were pressed for the game. */
  private readonly down = new Set<string>();
  /** Buttons whose press worked a menu or the scan, or was captured: nothing for the game. */
  private readonly spent = new Set<string>();
  /** Listening to the mouse, and which of its buttons are down. */
  private mouse = false;
  private readonly mouseDown = new Set<string>();
  /** Mouse buttons whose last press SuperAble used: the browser must not act on them too. */
  private readonly usedButtons = new Set<string>();
  /** The press of the left button was SuperAble's: its click must not reach the page. */
  private swallowClick = false;

  constructor(
    private readonly store: ConfigStore,
    private readonly getArea: () => Element | null = () => null,
    headTracking: HeadTrackingOptions = {}
  ) {
    this.config = store.get();
    // The game's screens follow the tracking status the way they follow the settings.
    this.head = new HeadTracker(headTracking, () => {
      store.notify();
    });
    this.gaze = new GazePointer(
      getArea,
      () => this.config.input.dwellTimeMs,
      () => this.menu.getRoot()
    );
    this.menu = new MenuNavigator({
      poll: () => {
        this.poll();
      },
      getScanMs: () => {
        const { oneSwitchEnabled, oneSwitchIntervalMs } = this.config.input;
        return oneSwitchEnabled ? oneSwitchIntervalMs : null;
      },
      isBusy: () => this.capture !== null,
    });
    this.unsubscribe = store.subscribe((config) => {
      const scanning = this.config.input.oneSwitchEnabled;
      const hadButtons = this.hasScreenButtons();
      this.config = config;
      if (hadButtons && !this.hasScreenButtons()) {
        // What the player switched on with an on-screen button has no button to switch it off.
        this.left?.latched.clear();
        for (const state of this.actions.values()) {
          state.latched = false;
        }
      }
      if (config.input.oneSwitchEnabled && !scanning) {
        this.restartScan();
      }
      this.applyConfig();
    });
    this.applyConfig();
  }

  public defineActions(actions: Readonly<Record<string, ActionDefinition>>): void {
    this.actions.clear();
    for (const [id, definition] of Object.entries(actions ?? {})) {
      const state = this.createState(id, definition);
      if (state) {
        this.actions.set(id, state);
      }
    }
    this.hasConditions = [...this.actions.values()].some(
      ({ onScreen }) => typeof onScreen === "function"
    );
    this.restartScan();
    this.applyConfig();
    if (this.actions.size > 0) {
      this.listen();
    }
  }

  public isActive(action: string): boolean {
    this.poll();
    const state = this.find(action);
    return state !== undefined && this.isOn(state, now());
  }

  public isTriggered(action: string): boolean {
    this.poll();
    const state = this.find(action);
    if (!state || !this.isUsable(state)) {
      return false;
    }
    const time = now();
    if (state.pressedAt !== null) {
      const fresh = time - state.pressedAt <= PRESS_LIMIT_MS;
      state.presses = fresh ? state.presses - 1 : 0;
      if (state.presses <= 0) {
        state.pressedAt = null;
      }
      if (fresh) {
        return true;
      }
    }
    // A latched action cannot be mashed by its player: it repeats whatever the setting says.
    const repeats =
      (this.usesAntiMash(state) && state.held.size > 0) ||
      (state.supportsAntiMash && state.latched);
    if (repeats) {
      if (time - state.repeatAt >= state.mashIntervalMs) {
        // Keep the rhythm, but never pile up presses after a long gap.
        state.repeatAt = Math.max(state.repeatAt + state.mashIntervalMs, time - PRESS_TTL_MS);
        return true;
      }
    }
    return false;
  }

  public getAxis(axis: string): number {
    this.poll();
    const time = now();
    let value = 0;
    let limit = 1;
    let known = false;
    for (const state of this.actions.values()) {
      if (state.axis?.name === axis) {
        known = true;
        limit = state.axis.look ? Math.max(limit, this.config.input.sensitivity) : limit;
        value += state.axis.value * this.amountOf(state, time);
      }
    }
    if (!known) {
      this.warnOnce(`axis:${axis}`, `Unknown axis "${axis}": no defined action declares it.`);
    }
    return Math.max(-limit, Math.min(limit, value));
  }

  public setEnabled(enabled: boolean): void {
    if (enabled === this.enabled) {
      return;
    }
    this.enabled = enabled;
    this.onScreen = null;
    this.restartScan();
    this.releaseAll();
    // Nobody may have read the gamepads meanwhile: what is down by now is not a new press.
    this.poll(true, true);
    this.holdAgain();
  }

  public setContext(context: string | null): void {
    const next = typeof context === "string" ? context : null;
    if (next === this.context) {
      return;
    }
    const previous = this.context;
    this.context = next;
    this.onScreen = null;
    this.restartScan();
    // The controls screen that asked for a new key is gone.
    this.cancelCapture();
    // What was switched on stays on where it still works, like a held key. The rest belongs to
    // the part of the game the player just left, and is on again when they come straight back
    // from there (a pause, a map). Not what is mashed: it would press by itself in a screen that
    // the player has only just reached.
    const back = this.left?.context === next ? this.left : null;
    const toggled = new Set<string>();
    const latched = new Set<string>();
    this.left = { context: previous, toggled, latched };
    const states = [...this.actions.values()];
    for (const state of states) {
      const wasLatched = state.latched && !state.supportsAntiMash;
      this.letGo(state);
      if (this.isUsable(state)) {
        state.latched = wasLatched;
        continue;
      }
      if (state.toggled) {
        toggled.add(state.id);
      }
      if (wasLatched) {
        latched.add(state.id);
      }
      state.toggled = false;
    }
    for (const state of states) {
      if (back?.toggled.has(state.id) && this.usesToggle(state)) {
        state.toggled = true;
      }
      const goesElsewhere = states.some(
        (other) => other.latched && state.axis && other.axis?.name === state.axis.name
      );
      if (back?.latched.has(state.id) && !goesElsewhere) {
        state.latched = true;
      }
    }
    this.poll(true, true);
    this.holdAgain();
  }

  /**
   * A key that is still down goes on being held (walking on after a pause), for the actions it
   * drives now. It is not a new press.
   */
  private holdAgain(isWanted: (code: string) => boolean = () => true): void {
    const time = now();
    for (const code of [...this.down, ...this.padPressed]) {
      if (!this.spent.has(code) && !this.menu.takes(code) && isWanted(code)) {
        this.hold(code, time);
      }
    }
  }

  public getActions(): ReadonlyArray<ActionInfo> {
    this.infos ??= Object.freeze(
      [...this.actions.values()].map((state) =>
        Object.freeze({
          id: state.id,
          label: state.label,
          keys: Object.freeze([...this.keysOf(state)]),
          defaultKeys: state.defaultKeys,
          supportsToggle: state.supportsToggle,
          toggle: this.usesToggle(state),
          supportsAntiMash: state.supportsAntiMash,
          antiMash: this.usesAntiMash(state),
          contexts: state.contexts,
          onScreen: state.onScreen !== false,
        })
      )
    );
    return this.infos;
  }

  public getAction(action: string): ActionInfo | null {
    const state = this.find(action);
    return (state && this.getActions().find((info) => info.id === state.id)) ?? null;
  }

  public rebind(action: string, keys: ReadonlyArray<string>): ReadonlyArray<string> {
    const state = this.find(action);
    if (!state || !isStringArray(keys)) {
      return [];
    }
    const wanted = unique(keys);
    // Keys of the devices that are not named stay: a new keyboard key keeps the gamepad button.
    const devices = new Set(wanted.map(deviceOf));
    const kept =
      wanted.length === 0 ? [] : this.keysOf(state).filter((key) => !devices.has(deviceOf(key)));
    const all = unique([...kept, ...wanted]);
    const patch: Record<string, string[]> = {
      // Keyboard keys first, then gamepad inputs and head movements.
      [state.id]: [
        ...all.filter((key) => deviceOf(key) === "keyboard"),
        ...all.filter((key) => deviceOf(key) !== "keyboard"),
      ],
    };
    const losers = this.takeFromOthers(state, () => wanted);
    this.store.update({ input: { keyBindings: { ...patch, ...losers } } });
    return Object.keys(losers);
  }

  public resetBindings(action?: string): ReadonlyArray<string> {
    if (action === undefined) {
      const all = Object.keys(this.config.input.keyBindings);
      this.store.update({
        input: { keyBindings: Object.fromEntries(all.map((id) => [id, undefined])) },
      });
      return [];
    }
    const state = this.find(action);
    // Its keys come back from the actions the player gave them to. Two actions that share a key
    // by default go on sharing it: the game wants that.
    const losers = state
      ? this.takeFromOthers(state, (other) =>
          state.defaultKeys.filter((key) => !other.defaultKeys.includes(key))
        )
      : {};
    this.store.update({ input: { keyBindings: { ...losers, [action]: undefined } } });
    return Object.keys(losers);
  }

  /**
   * The keys left to the actions that lose some to `state`. The same key may serve two actions
   * that never work at the same time (menu and game).
   */
  private takeFromOthers(
    state: ActionState,
    getKeys: (other: ActionState) => ReadonlyArray<string>
  ): Record<string, string[]> {
    const losers: Record<string, string[]> = {};
    for (const other of this.actions.values()) {
      if (other === state || !this.overlaps(state, other)) {
        continue;
      }
      const taken = getKeys(other);
      const current = this.keysOf(other);
      const kept = current.filter((key) => !taken.includes(key));
      if (kept.length !== current.length) {
        losers[other.id] = kept;
      }
    }
    return losers;
  }

  public captureKey(): Promise<string | null> {
    this.capture?.(null);
    this.listen();
    const result = new Promise<string | null>((resolve) => {
      this.capture = (code) => {
        this.capture = null;
        if (this.captureTimer !== null) {
          clearInterval(this.captureTimer);
          this.captureTimer = null;
        }
        resolve(code);
      };
    });
    // Gamepad inputs already pressed are not new presses; then keep looking for one.
    this.poll(true, true);
    this.captureTimer = setInterval(() => {
      this.poll(true);
    }, CAPTURE_POLL_MS);
    return result;
  }

  public cancelCapture(): void {
    this.capture?.(null);
  }

  /**
   * The player answered the "press a key" prompt. Escape is a no, and so is the switch of a
   * one-switch player: it is all they have to leave the prompt with.
   */
  private answer(code: string): void {
    this.capture?.(code === "Escape" || this.isSwitch(code) ? null : code);
  }

  public getKeyLabel(code: string): string {
    return describeKey(code, this.layout);
  }

  public activate(action: string): void {
    const state = this.find(action);
    if (!state || !this.isUsable(state)) {
      return;
    }
    const time = now();
    const isHeld = state.axis !== undefined || state.supportsToggle || state.supportsAntiMash;
    if (!isHeld) {
      this.notePress(state, time);
      state.tapUntil = time + TAP_MS;
      return;
    }
    if (this.isSwitchedOn(state)) {
      state.latched = state.toggled = false;
      if (state.supportsToggle) {
        // As with its key: also the click that turns it off is a press (jump, hold to glide).
        this.notePress(state, time);
      }
      return;
    }
    state.latched = true;
    this.notePress(state, time);
    state.repeatAt = time;
    // One direction at a time: going left lets go of going right.
    for (const other of this.actions.values()) {
      if (other !== state && state.axis && other.axis?.name === state.axis.name) {
        other.latched = other.toggled = false;
      }
    }
  }

  public release(action?: string): void {
    if (action === undefined) {
      this.left = null;
      this.releaseAll();
      for (const state of this.actions.values()) {
        state.toggled = false;
      }
      return;
    }
    const state = this.find(action);
    if (state) {
      this.left?.toggled.delete(action);
      this.left?.latched.delete(action);
      this.letGo(state);
      state.toggled = false;
    }
  }

  public setMenu(menu: Element | null): void {
    const wasOpen = this.menu.isOpen();
    this.menu.open(menu);
    this.onScreen = null;
    this.restartScan();
    if (menu) {
      this.listen();
      // The gamepad inputs that work the menu let go of the game.
      for (const state of this.actions.values()) {
        for (const code of [...state.held].filter((held) => this.menu.takes(held))) {
          state.held.delete(code);
        }
      }
    } else if (wasOpen) {
      this.holdAgain((code) => isGamepadCode(code));
    }
  }

  public getMenuScan(): DwellState | null {
    return this.menu.getScan();
  }

  public getOnScreenActions(): OnScreenActions | null {
    const { oneSwitchEnabled } = this.config.input;
    if (!this.hasScreenButtons()) {
      return null;
    }
    this.poll();
    const actions = this.getOnScreenList(true);
    if (!oneSwitchEnabled || actions.length === 0) {
      return { actions, scanIndex: -1, scanProgress: 0 };
    }
    const time = now();
    const { index, progress } = this.scanAt(time, actions.length);
    const { id } = actions[index]!;
    if (id !== this.lit?.id) {
      this.lit = { id, index, since: time, before: this.lit?.id ?? id };
    }
    return { actions, scanIndex: index, scanProgress: progress };
  }

  public isPointerLockAllowed(): boolean {
    return !this.config.input.eyeGazeMode;
  }

  public getEdgeLook(): { readonly x: number; readonly y: number } {
    return this.gaze.getEdgeLook(this.config.input.sensitivity);
  }

  public getDwell(): DwellState | null {
    return this.gaze.getDwell();
  }

  public getHeadTracking(): HeadTrackingState {
    return this.head.getState();
  }

  public calibrateHead(): void {
    this.head.calibrate();
  }

  public dispose(): void {
    this.unsubscribe();
    this.cancelCapture();
    this.gaze.stop();
    this.menu.open(null);
    this.head.dispose();
    if (this.listening) {
      window.removeEventListener("keydown", this.onKeyDown, true);
      window.removeEventListener("keyup", this.onKeyUp, true);
      window.removeEventListener("blur", this.onBlur);
      this.listening = false;
    }
    this.actions.clear();
    this.keyMap.clear();
    this.infos = null;
    this.onScreen = null;
    this.listenToMouse(false);
  }

  private createState(id: string, definition: ActionDefinition): ActionState | null {
    const valid =
      typeof definition === "object" &&
      definition !== null &&
      typeof definition.label === "string" &&
      definition.label.trim() !== "" &&
      isStringArray(definition.defaultKeys);
    if (!valid) {
      console.warn(
        `[SuperAble] Action "${id}" needs a label and a defaultKeys list: it was skipped.`
      );
      return null;
    }
    const rate =
      typeof definition.mashRate === "number" && Number.isFinite(definition.mashRate)
        ? Math.min(30, Math.max(1, definition.mashRate))
        : DEFAULT_MASH_RATE;
    for (const key of definition.defaultKeys) {
      if (!isKnownCode(key)) {
        this.warnOnce(
          `key:${key}`,
          `Action "${id}": no key, button or movement is called "${key}". Use names such as ` +
            '"KeyW", "Space", "MouseButton0", "GamepadButton0", "GamepadAxis0+".'
        );
      }
    }
    const { axis, context = [] } = definition;
    const contexts: ReadonlyArray<unknown> = Array.isArray(context) ? context : [context];
    return {
      id,
      label: definition.label.trim(),
      defaultKeys: Object.freeze(unique(definition.defaultKeys)),
      supportsToggle: definition.supportsToggle === true,
      supportsAntiMash: definition.supportsAntiMash === true,
      mashIntervalMs: 1000 / rate,
      axis:
        axis && typeof axis.name === "string" && (axis.value === 1 || axis.value === -1)
          ? Object.freeze({ name: axis.name, value: axis.value, look: axis.look === true })
          : undefined,
      contexts: Object.freeze(
        contexts.filter((name): name is string => typeof name === "string" && name !== "")
      ),
      onScreen: definition.onScreen ?? true,
      held: new Set(),
      toggled: false,
      latched: false,
      tapUntil: 0,
      pressedAt: null,
      presses: 0,
      framesSincePress: 0,
      repeatAt: 0,
    };
  }

  private find(action: string): ActionState | undefined {
    const state = this.actions.get(action);
    if (!state) {
      this.warnOnce(`action:${action}`, `Unknown action "${action}": define it first.`);
    }
    return state;
  }

  private warnOnce(key: string, message: string): void {
    if (!this.warned.has(key)) {
      this.warned.add(key);
      console.warn(`[SuperAble] ${message}`);
    }
  }

  private keysOf(state: ActionState): ReadonlyArray<string> {
    return this.config.input.keyBindings[state.id] ?? state.defaultKeys;
  }

  /** The player's own choice wins; without one, the One hand preset turns it on. */
  private usesToggle(state: ActionState): boolean {
    return (
      state.supportsToggle &&
      (this.config.input.holdToToggle[state.id] ?? this.config.presets.oneHand)
    );
  }

  private usesAntiMash(state: ActionState): boolean {
    return (
      state.supportsAntiMash &&
      (this.config.input.antiMashing[state.id] ?? this.config.presets.oneHand)
    );
  }

  /** The action can be used now: input is on and the action belongs to the current context. */
  private isUsable(state: ActionState): boolean {
    return (
      this.enabled &&
      (state.contexts.length === 0 ||
        this.context === null ||
        state.contexts.includes(this.context))
    );
  }

  /** Two actions can work at the same time (they would fight over a shared key). */
  private overlaps(a: ActionState, b: ActionState): boolean {
    return (
      a.contexts.length === 0 ||
      b.contexts.length === 0 ||
      a.contexts.some((context) => b.contexts.includes(context))
    );
  }

  /** On without a key held down: toggled by its key, or by `activate()`. */
  private isSwitchedOn(state: ActionState): boolean {
    return state.latched || (this.usesToggle(state) && state.toggled);
  }

  private isOn(state: ActionState, time: number): boolean {
    if (!this.isUsable(state)) {
      return false;
    }
    const pressed = this.usesToggle(state) ? [...state.held].some(isAnalog) : state.held.size > 0;
    return pressed || this.isSwitchedOn(state) || time < state.tapUntil;
  }

  /** How far the action is pressed, from 0 to 1: a stick pushed halfway gives about 0.5. */
  private amountOf(state: ActionState, time: number): number {
    if (!this.isUsable(state)) {
      return 0;
    }
    // A key is pressed or not; one that turns the camera does it at the player's speed all the same.
    const full = this.applySensitivity(1, state);
    if (this.isSwitchedOn(state) || time < state.tapUntil) {
      return full;
    }
    const toggles = this.usesToggle(state);
    let amount = 0;
    for (const key of this.keysOf(state)) {
      const pushed = this.padValues.get(key);
      const isElsewhere = this.menu.takes(key) || this.spent.has(key) || this.isSwitch(key);
      if (isElsewhere || (toggles && !isAnalog(key))) {
        continue;
      }
      if (pushed !== undefined) {
        // A stick or trigger says how far it is pushed, also before it counts as pressed.
        amount = Math.max(
          amount,
          isAnalog(key) || state.axis?.look ? this.applySensitivity(pushed, state) : pushed
        );
      } else if (state.held.has(key)) {
        return full;
      }
    }
    return amount;
  }

  /**
   * The player's sensitivity. Looking around goes that much faster or slower. For everything
   * else, above 1 a small move of a stick or the head is enough for full speed, and below 1 a
   * small move does less; pushed all the way, walking keeps its full speed.
   */
  private applySensitivity(pushed: number, state: ActionState): number {
    const { sensitivity } = this.config.input;
    if (state.axis?.look) {
      return pushed * sensitivity;
    }
    return sensitivity >= 1 ? Math.min(1, pushed * sensitivity) : Math.pow(pushed, 1 / sensitivity);
  }

  /**
   * The actions on screen. `ask`: the game draws them now, so its own conditions are asked again;
   * otherwise it is what the player saw last.
   */
  private getOnScreenList(ask = false): ReadonlyArray<ActionInfo> {
    if (!this.enabled || this.menu.isOpen()) {
      // The controls of the menu are the ones to use now.
      return NO_ACTIONS;
    }
    if (this.onScreen === null || (ask && this.hasConditions)) {
      const list = this.getActions().filter(({ id }) => {
        const state = this.actions.get(id);
        return state !== undefined && this.isUsable(state) && this.isWantedOnScreen(state);
      });
      const shown = this.onScreen;
      if (list.length !== shown?.length || list.some((info, index) => info !== shown[index])) {
        if (shown?.length === 0) {
          this.restartScan();
        } else {
          this.keepLit(list);
        }
        this.onScreen = Object.freeze(list);
      }
    }
    return this.onScreen ?? NO_ACTIONS;
  }

  private isWantedOnScreen(state: ActionState): boolean {
    // One that is on stays: the player could not turn it off.
    return typeof state.onScreen === "function"
      ? this.isSwitchedOn(state) || state.onScreen()
      : state.onScreen;
  }

  /**
   * Another list of actions: the lit one stays lit for the rest of its turn. If it is gone, the
   * one in its place gets a full turn.
   */
  private keepLit(list: ReadonlyArray<ActionInfo>): void {
    const { lit } = this;
    if (!lit || list.length === 0) {
      return;
    }
    const time = now();
    const index = list.findIndex(({ id }) => id === lit.id);
    const place = index < 0 ? lit.index % list.length : index;
    const began = index < 0 ? time : lit.since;
    this.scanStartedAt = began - place * this.config.input.oneSwitchIntervalMs;
    lit.index = place;
  }

  /** The player uses the game's on-screen buttons. */
  private hasScreenButtons(): boolean {
    return this.config.input.oneSwitchEnabled || this.config.input.eyeGazeMode;
  }

  /** One-switch scanning is running: the switch picks actions instead of pressing its key. */
  private isScanning(): boolean {
    return (
      this.config.input.oneSwitchEnabled &&
      (this.menu.isOpen() || this.getOnScreenList().length > 0)
    );
  }

  /** Which on-screen action is lit at `time`, and for how long it has been (0 to 1). */
  private scanAt(time: number, count: number): { index: number; progress: number } {
    const steps = Math.max(0, time - this.scanStartedAt) / this.config.input.oneSwitchIntervalMs;
    return { index: Math.floor(steps) % count, progress: steps - Math.floor(steps) };
  }

  private restartScan(): void {
    this.scanStartedAt = now();
    this.lit = null;
  }

  /**
   * The switch was pressed: does the lit action, which stays lit for one more turn. Lit is what
   * the player saw when they pressed: in a game that stutters, the press can be handled late, and
   * the scan can have moved on without a frame to show it.
   */
  private pickScanned(pressedAt: number): void {
    if (this.menu.isOpen()) {
      this.menu.pick(pressedAt);
      return;
    }
    const actions = this.getOnScreenList();
    const { lit } = this;
    const seen = lit && (lit.since <= pressedAt ? lit.id : lit.before);
    const id = seen ?? actions[this.scanAt(pressedAt, actions.length).index]?.id;
    if (id === undefined) {
      return;
    }
    const index = actions.findIndex((info) => info.id === id);
    if (index >= 0) {
      const since = now();
      this.scanStartedAt = since - index * this.config.input.oneSwitchIntervalMs;
      this.lit = { id, index, since, before: id };
    }
    this.activate(id);
  }

  /** Keeps a press until the game reads it (`isTriggered`) or it gets too old. */
  private notePress(state: ActionState, time: number): void {
    state.presses = state.supportsAntiMash ? Math.min(state.presses + 1, MAX_PRESSES) : 1;
    state.pressedAt = time;
    state.framesSincePress = 0;
    if (!this.countingFrames && typeof requestAnimationFrame === "function") {
      this.countingFrames = true;
      requestAnimationFrame(this.onFrame);
    }
  }

  /** Runs once per frame, only while a press waits to be read. */
  private readonly onFrame = (): void => {
    const time = now();
    let waiting = false;
    for (const state of this.actions.values()) {
      if (state.pressedAt === null) {
        continue;
      }
      state.framesSincePress += 1;
      if (state.framesSincePress >= PRESS_TTL_FRAMES && time - state.pressedAt > PRESS_TTL_MS) {
        state.pressedAt = null;
        state.presses = 0;
      } else {
        waiting = true;
      }
    }
    this.countingFrames = waiting;
    if (waiting) {
      requestAnimationFrame(this.onFrame);
    }
  };

  /** The key does something in the game right now. */
  private drives(code: string): boolean {
    return this.enabled && (this.keyMap.get(code)?.some((state) => this.isUsable(state)) ?? false);
  }

  /** A key, mouse button or gamepad input went down. */
  private press(code: string, time: number, pressedAt = time): void {
    const isSwitch = this.isSwitch(code);
    if ((isSwitch || this.menu.takes(code)) && !isAnalog(code)) {
      this.spent.add(code);
    }
    if (isSwitch) {
      this.pickScanned(pressedAt);
      return;
    }
    if (this.menu.takes(code)) {
      this.menu.press(code, (other) => this.padPressed.has(other));
      return;
    }
    if (!isGamepadCode(code) && !isHeadCode(code)) {
      this.down.add(code);
    }
    for (const state of this.hold(code, time)) {
      this.notePress(state, time);
      // A stick is never a toggle: it is let go by coming back to the middle.
      if (this.usesToggle(state) && !isAnalog(code)) {
        state.toggled = !this.isSwitchedOn(state);
        state.latched = false;
      }
    }
  }

  /** The key counts as held for the actions it drives now; returns those that were not held. */
  private hold(code: string, time: number): ActionState[] {
    const started: ActionState[] = [];
    for (const state of this.keyMap.get(code) ?? []) {
      if (!this.isUsable(state)) {
        continue;
      }
      if (state.held.size === 0) {
        state.repeatAt = time;
        started.push(state);
      }
      state.held.add(code);
    }
    return started;
  }

  /** The player's single switch, while it has something to pick from. */
  private isSwitch(code: string): boolean {
    return this.config.input.switchKeys.includes(code) && this.isScanning();
  }

  private keyUp(code: string): void {
    this.menu.release(code);
    this.down.delete(code);
    this.spent.delete(code);
    for (const state of this.actions.values()) {
      state.held.delete(code);
    }
  }

  /** True when a gamepad may matter now: a bound input, the single switch, or a new key wanted. */
  private needsGamepads(): boolean {
    if (this.capture !== null || this.menu.isOpen() || this.config.input.oneSwitchEnabled) {
      return true;
    }
    for (const code of this.keyMap.keys()) {
      if (isGamepadCode(code)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Reads the gamepads (the Gamepad API has no events for buttons and sticks) and the head
   * tracker. Called when the game asks for input, so nothing runs while nobody asks. `quiet`
   * only takes note of what is pressed, without pressing anything.
   */
  private poll(force = false, quiet = false): void {
    const time = now();
    if (!force && time - this.polledAt < POLL_EVERY_MS) {
      return;
    }
    this.polledAt = time;
    const tracking = this.head.getState().status === "on";
    const pads = this.needsGamepads() ? getGamepads() : [];
    if (!tracking && pads.length === 0 && this.padPressed.size === 0) {
      this.padValues.clear();
      return;
    }
    const { deadzone } = this.config.input;
    const before = this.padPressed;
    const pressed = readPressed(pads, deadzone, before);
    const head = tracking ? this.head.read(deadzone) : null;
    for (const [code, pushed] of head ?? []) {
      if (pushed >= (before.has(code) ? RELEASE_AT : PRESS_AT)) {
        pressed.add(code);
      }
    }
    this.padPressed = pressed;

    this.padValues.clear();
    for (const code of this.keyMap.keys()) {
      if (isHeadCode(code)) {
        this.padValues.set(code, head?.get(code) ?? 0);
      } else if (isGamepadCode(code)) {
        this.padValues.set(code, readGamepadValue(code, pads, deadzone));
      }
    }
    for (const code of before) {
      if (!pressed.has(code)) {
        this.keyUp(code);
      }
    }
    for (const code of pressed) {
      if (before.has(code) || quiet) {
        continue;
      }
      if (this.capture) {
        // The new key for an action: it does nothing else.
        this.spent.add(code);
        this.answer(code);
        return;
      }
      this.press(code, time);
    }
  }

  /** Rebuilds what depends on the settings: key map, toggles that were turned off. */
  private applyConfig(): void {
    this.infos = null;
    this.onScreen = null;
    if (this.config.input.eyeGazeMode) {
      this.gaze.start();
    } else {
      this.gaze.stop();
    }
    if (this.config.input.webcamHeadTrackingEnabled) {
      this.head.start();
    } else if (this.head.getState().status !== "off") {
      this.head.stop();
    }
    this.keyMap = new Map();
    for (const state of this.actions.values()) {
      const keys = this.keysOf(state);
      for (const key of keys) {
        const list = this.keyMap.get(key);
        if (list) {
          list.push(state);
        } else {
          this.keyMap.set(key, [state]);
        }
      }
      for (const key of state.held) {
        if (!keys.includes(key)) {
          state.held.delete(key);
        }
      }
      if (!this.usesToggle(state)) {
        state.toggled = false;
      }
    }
    this.listenToMouse();
  }

  private releaseAll(): void {
    for (const state of this.actions.values()) {
      this.letGo(state);
    }
  }

  private letGo(state: ActionState): void {
    state.held.clear();
    state.pressedAt = null;
    state.presses = 0;
    state.latched = false;
    state.tapUntil = 0;
  }

  private listen(): void {
    if (this.listening || typeof window === "undefined") {
      return;
    }
    this.listening = true;
    // Capture phase: the game's own handlers cannot hide keys from SuperAble.
    window.addEventListener("keydown", this.onKeyDown, true);
    window.addEventListener("keyup", this.onKeyUp, true);
    window.addEventListener("blur", this.onBlur);
    this.loadLayout();
  }

  /** Key names follow the player's layout where the browser can tell (Chrome, Edge). */
  private loadLayout(): void {
    if (this.layoutRequested || typeof navigator === "undefined") {
      return;
    }
    this.layoutRequested = true;
    const keyboard = (
      navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<KeyboardLayout> } }
    ).keyboard;
    if (typeof keyboard?.getLayoutMap !== "function") {
      return;
    }
    keyboard.getLayoutMap().then(
      (layout) => {
        this.layout = layout;
        // Key names may have changed: let the game's controls screen draw again.
        this.store.notify();
      },
      () => undefined
    );
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (isOwnKey(event)) {
      return;
    }
    if (this.capture) {
      if (event.code === "") {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      // A key still held from before (e.g. Enter on the "change key" button) is not a new press.
      if (!event.repeat) {
        this.swallowKeyUp = event.code;
        this.answer(event.code);
      }
      return;
    }
    const target = targetOf(event);
    const isSwitch = this.isSwitch(event.code) && !(target && isTextField(target));
    if (isSwitch || (event.repeat && event.code === this.swallowKeyUp)) {
      // The switch is for the lit action or control: it must not scroll the page or press the
      // button that has the focus as well.
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) {
        this.swallowKeyUp = event.code;
        this.pickScanned(event.timeStamp);
      }
      return;
    }
    // The key belongs to what has the focus: typing in a field, pressing a button.
    if (target && usesKey(target, event.code)) {
      if (event.code === "Enter") {
        // Browsers press a button again and again while Enter is held: a slow finger would go
        // through one screen after the other. A held key presses once, like a gamepad's button,
        // also when this press closes the menu.
        this.heldInMenu = this.menu.isOpen() || (event.repeat && this.heldInMenu);
        if (event.repeat && this.heldInMenu && isButton(target)) {
          event.preventDefault();
        }
      }
      return;
    }
    const hasModifier = event.ctrlKey || event.altKey || event.metaKey;
    const isFree = event.code !== "Tab" || this.isOnGame(target);
    if (PAGE_KEYS.has(event.code) && !hasModifier && isFree && this.drives(event.code)) {
      event.preventDefault();
    }
    if (!event.repeat) {
      this.press(event.code, now(), event.timeStamp);
    }
  };

  /**
   * The focus is on the game, not on something else of the page or in an open menu: from there,
   * Tab is how a keyboard player gets on.
   */
  private isOnGame(target: Element | null): boolean {
    const area = this.getArea();
    const isGame = target === document.body || (area !== null && target?.contains(area) === true);
    return isGame && !this.menu.isOpen();
  }

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    if (isOwnKey(event)) {
      return;
    }
    if (this.swallowKeyUp !== null && event.code === this.swallowKeyUp) {
      this.swallowKeyUp = null;
      event.preventDefault();
      event.stopPropagation();
    }
    // Always processed, whatever has focus, so no key ever stays stuck down.
    this.keyUp(event.code);
    if (event.code === "MetaLeft" || event.code === "MetaRight") {
      // macOS does not say when a key is let go while Cmd is down.
      for (const code of [...this.down].filter((key) => !isMouseCode(key))) {
        this.keyUp(code);
      }
    }
  };

  /** The game gave the mouse buttons to SuperAble: at least one action has one by default. */
  private usesMouse(): boolean {
    return [...this.actions.values()].some((state) => state.defaultKeys.some(isMouseCode));
  }

  /** Listens to the mouse only while something can use its buttons. */
  private listenToMouse(
    on = this.config.input.oneSwitchEnabled ||
      this.usesMouse() ||
      [...this.keyMap.keys()].some(isMouseCode)
  ): void {
    if (on === this.mouse || typeof window === "undefined") {
      return;
    }
    this.mouse = on;
    this.mouseDown.clear();
    this.usedButtons.clear();
    this.swallowClick = false;
    for (const type of MOUSE_EVENTS) {
      if (on) {
        window.addEventListener(type, this.onMouse, true);
      } else {
        window.removeEventListener(type, this.onMouse, true);
      }
    }
    for (const type of MOUSE_DEFAULTS) {
      if (on) {
        window.addEventListener(type, this.onMouseDefault, true);
      } else {
        window.removeEventListener(type, this.onMouseDefault, true);
      }
    }
  }

  /**
   * Any mouse event says which buttons are down: a second button pressed while the first is
   * held comes as a movement, not as a press.
   */
  private readonly onMouse = (event: PointerEvent): void => {
    if (event.pointerType === "touch") {
      return;
    }
    if (event.type === "pointermove" && event.button === -1 && document.pointerLockElement) {
      // With the pointer locked every release arrives, and the movements of automated browsers
      // (Playwright and the like) say that no button is down.
      return;
    }
    const down = readMouseButtons(event.buttons);
    for (const code of [...this.mouseDown]) {
      if (!down.includes(code)) {
        this.mouseDown.delete(code);
        this.keyUp(code);
        if (code === "MouseButton0" && this.swallowClick) {
          // The click comes right after the release, or not at all: the prompt may be gone.
          setTimeout(() => {
            this.swallowClick = false;
          }, 0);
        }
      }
    }
    for (const code of down) {
      if (!this.mouseDown.has(code)) {
        this.mouseDown.add(code);
        if (this.pressMouse(code, event)) {
          this.usedButtons.add(code);
        } else {
          this.usedButtons.delete(code);
        }
      }
    }
  };

  /** Returns true when the press was for SuperAble. */
  private pressMouse(code: string, event: PointerEvent): boolean {
    const target = targetOf(event);
    const isLeft = code === "MouseButton0";
    this.swallowClick = false;
    // A click on one of the game's buttons is for that button.
    if (isLeft && !document.pointerLockElement && target?.closest(`${CONTROLS}, label`)) {
      return false;
    }
    // A switch that acts as a mouse: a click on the game canvas, or next to the controls of an
    // open menu, is a switch press.
    const isSwitchPress =
      isLeft &&
      this.isScanning() &&
      target !== null &&
      (this.menu.isOpen() || target === this.getArea());
    if (this.capture) {
      if (isSwitchPress) {
        this.swallowClick = this.mouse;
        this.cancelCapture();
        return true;
      }
      if (this.usesMouse()) {
        this.swallowClick = isLeft;
        this.answer(code);
        return true;
      }
      return false;
    }
    if (isSwitchPress) {
      this.pickScanned(event.timeStamp);
      // Without the click: the game may have started with this press, and it has uses for clicks.
      this.swallowClick = this.mouse;
      return true;
    }
    const used = this.isSwitch(code) || this.drives(code);
    this.press(code, now(), event.timeStamp);
    return used;
  }

  private readonly onMouseDefault = (event: MouseEvent): void => {
    if (this.swallowClick && event.type === "click") {
      this.swallowClick = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const code = event.type === "contextmenu" ? "MouseButton2" : `MouseButton${event.button}`;
    // The left button gives the page its focus: that stays.
    if (this.usedButtons.has(code) && code !== "MouseButton0") {
      event.preventDefault();
    }
  };

  /** Key releases are not delivered while the window is unfocused: let go of everything. */
  private readonly onBlur = (): void => {
    this.down.clear();
    this.releaseAll();
  };
}
