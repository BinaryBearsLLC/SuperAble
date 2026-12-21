import type { ConfigStore } from "../core/store.js";
import type { A11yConfig, DeepReadonly } from "../core/types.js";
import { describeKey } from "./keys.js";
import type { KeyboardLayout } from "./keys.js";
import type { ActionDefinition, ActionInfo, InputModule } from "./types.js";

/** A press nobody read within this time is dropped, so it never fires late (ms). */
const PRESS_TTL_MS = 500;
const DEFAULT_MASH_RATE = 8;

interface ActionState {
  readonly id: string;
  readonly label: string;
  readonly defaultKeys: ReadonlyArray<string>;
  readonly supportsToggle: boolean;
  readonly supportsAntiMash: boolean;
  /** Time between the presses made while the key is held with anti-mashing on (ms). */
  readonly mashIntervalMs: number;
  readonly axis: { readonly name: string; readonly value: -1 | 1 } | undefined;
  /** Keys of this action that are down right now. */
  readonly held: Set<string>;
  /** Hold-to-toggle: whether the action is switched on. */
  toggled: boolean;
  /** When the last unread press happened, or null. */
  pressedAt: number | null;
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

const FIELDS = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';
const BUTTONS =
  'button, a[href], summary, [role="button"], [role="switch"], [role="checkbox"], ' +
  '[role="radio"], [role="tab"], [role="menuitem"], [role="link"], [role="option"]';

/** True when the key belongs to what has focus (typing in a field, pressing a button). */
function belongsToControl(event: KeyboardEvent): boolean {
  const target = event.composedPath()[0] ?? event.target;
  if (typeof Element === "undefined" || !(target instanceof Element)) {
    return false;
  }
  if (target.closest(FIELDS)) {
    return true;
  }
  const activates = event.code === "Space" || event.code === "Enter";
  return activates && target.closest(BUTTONS) !== null;
}

/**
 * Keyboard input as game actions, with the player's remapping, hold-to-toggle and
 * anti-mashing choices applied. It listens to the keyboard only once the game has defined
 * its actions, and draws nothing: the game builds its own controls screen from `getActions`.
 */
export class InputAdapter implements InputModule {
  private readonly actions = new Map<string, ActionState>();
  /** Key code -> actions it drives, for the current bindings. */
  private keyMap = new Map<string, ActionState[]>();
  private infos: ReadonlyArray<ActionInfo> | null = null;
  private config: DeepReadonly<A11yConfig>;
  private readonly unsubscribe: () => void;
  private enabled = true;
  private listening = false;
  private layout: KeyboardLayout | null = null;
  private layoutRequested = false;
  private capture: ((code: string | null) => void) | null = null;
  /** Key whose release must not reach the page (it ended a `captureKey`). */
  private swallowKeyUp: string | null = null;
  private readonly warned = new Set<string>();

  constructor(private readonly store: ConfigStore) {
    this.config = store.get();
    this.unsubscribe = store.subscribe((config) => {
      this.config = config;
      this.applyConfig();
    });
  }

  public defineActions(actions: Readonly<Record<string, ActionDefinition>>): void {
    this.actions.clear();
    for (const [id, definition] of Object.entries(actions ?? {})) {
      const state = this.createState(id, definition);
      if (state) {
        this.actions.set(id, state);
      }
    }
    this.applyConfig();
    if (this.actions.size > 0) {
      this.listen();
    }
  }

  public isActive(action: string): boolean {
    const state = this.find(action);
    if (!state) {
      return false;
    }
    return this.usesToggle(state) ? state.toggled : state.held.size > 0;
  }

  public isTriggered(action: string): boolean {
    const state = this.find(action);
    if (!state) {
      return false;
    }
    const time = now();
    if (state.pressedAt !== null) {
      const fresh = time - state.pressedAt <= PRESS_TTL_MS;
      state.pressedAt = null;
      if (fresh) {
        return true;
      }
    }
    if (this.usesAntiMash(state) && state.held.size > 0) {
      if (time - state.repeatAt >= state.mashIntervalMs) {
        // Keep the rhythm, but never pile up presses after a long gap.
        state.repeatAt = Math.max(state.repeatAt + state.mashIntervalMs, time - PRESS_TTL_MS);
        return true;
      }
    }
    return false;
  }

  public getAxis(axis: string): number {
    let value = 0;
    let known = false;
    for (const state of this.actions.values()) {
      if (state.axis?.name === axis) {
        known = true;
        if (this.isActive(state.id)) {
          value += state.axis.value;
        }
      }
    }
    if (!known) {
      this.warnOnce(`axis:${axis}`, `Unknown axis "${axis}": no defined action declares it.`);
    }
    return Math.max(-1, Math.min(1, value));
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.releaseAll();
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
        })
      )
    );
    return this.infos;
  }

  public rebind(action: string, keys: ReadonlyArray<string>): ReadonlyArray<string> {
    const state = this.find(action);
    if (!state || !isStringArray(keys)) {
      return [];
    }
    const wanted = unique(keys);
    const patch: Record<string, string[]> = { [state.id]: wanted };
    const losers: string[] = [];
    for (const other of this.actions.values()) {
      if (other === state) {
        continue;
      }
      const current = this.keysOf(other);
      const kept = current.filter((key) => !wanted.includes(key));
      if (kept.length !== current.length) {
        patch[other.id] = kept;
        losers.push(other.id);
      }
    }
    this.store.update({ input: { keyBindings: patch } });
    return losers;
  }

  public resetBindings(action?: string): void {
    const ids = action === undefined ? Object.keys(this.config.input.keyBindings) : [action];
    const patch: Record<string, undefined> = {};
    for (const id of ids) {
      patch[id] = undefined;
    }
    this.store.update({ input: { keyBindings: patch } });
  }

  public captureKey(): Promise<string | null> {
    this.capture?.(null);
    this.listen();
    return new Promise((resolve) => {
      this.capture = (code) => {
        this.capture = null;
        resolve(code);
      };
    });
  }

  public getKeyLabel(code: string): string {
    return describeKey(code, this.layout);
  }

  public dispose(): void {
    this.unsubscribe();
    this.capture?.(null);
    if (this.listening) {
      window.removeEventListener("keydown", this.onKeyDown, true);
      window.removeEventListener("keyup", this.onKeyUp, true);
      window.removeEventListener("blur", this.onBlur);
      this.listening = false;
    }
    this.actions.clear();
    this.keyMap.clear();
    this.infos = null;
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
    const axis = definition.axis;
    return {
      id,
      label: definition.label.trim(),
      defaultKeys: Object.freeze(unique(definition.defaultKeys)),
      supportsToggle: definition.supportsToggle === true,
      supportsAntiMash: definition.supportsAntiMash === true,
      mashIntervalMs: 1000 / rate,
      axis:
        axis && typeof axis.name === "string" && (axis.value === 1 || axis.value === -1)
          ? Object.freeze({ name: axis.name, value: axis.value })
          : undefined,
      held: new Set(),
      toggled: false,
      pressedAt: null,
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

  /** Rebuilds what depends on the settings: key map, toggles that were turned off. */
  private applyConfig(): void {
    this.infos = null;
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
  }

  private releaseAll(): void {
    for (const state of this.actions.values()) {
      state.held.clear();
      state.pressedAt = null;
    }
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
    if (this.capture) {
      if (event.code === "") {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      // A key still held from before (e.g. Enter on the "change key" button) is not a new press.
      if (!event.repeat) {
        this.swallowKeyUp = event.code;
        this.capture(event.code === "Escape" ? null : event.code);
      }
      return;
    }
    if (!this.enabled || event.repeat || belongsToControl(event)) {
      return;
    }
    const time = now();
    for (const state of this.keyMap.get(event.code) ?? []) {
      const wasUp = state.held.size === 0;
      state.held.add(event.code);
      if (wasUp) {
        state.pressedAt = time;
        state.repeatAt = time;
        if (this.usesToggle(state)) {
          state.toggled = !state.toggled;
        }
      }
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    if (this.swallowKeyUp !== null && event.code === this.swallowKeyUp) {
      this.swallowKeyUp = null;
      event.preventDefault();
      event.stopPropagation();
    }
    // Always processed, whatever has focus, so no key ever stays stuck down.
    for (const state of this.actions.values()) {
      state.held.delete(event.code);
    }
  };

  /** Key releases are not delivered while the window is unfocused: let go of everything. */
  private readonly onBlur = (): void => {
    this.releaseAll();
  };
}
