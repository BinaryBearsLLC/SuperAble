import type { Camera, Object3D, Scene, WebGLRenderer } from "three";
import { version as PACKAGE_VERSION } from "../package.json";
import { PRESET_DEFINITIONS, SETTING_RANGES, STORAGE_KEY } from "./core/defaults.js";
import { ConfigStore } from "./core/store.js";
import type {
  A11yConfig,
  A11yInputConfig,
  A11yPaceAudioConfig,
  A11yPresetsConfig,
  A11yUiConfig,
  A11yVisualConfig,
  ColorblindMode,
  ConfigListener,
  DeepPartial,
  DeepReadonly,
  PresetId,
  PresetInfo,
  SettingRange,
  SettingRanges,
} from "./core/types.js";
import { InputAdapter } from "./input/input.js";
import type {
  ActionDefinition,
  ActionInfo,
  DwellState,
  HeadTrackingOptions,
  HeadTrackingState,
  HeadTrackingStatus,
  InputModule,
  OnScreenActions,
} from "./input/types.js";
import { AudioCues } from "./pace-audio/audio.js";
import { Pace } from "./pace-audio/pace.js";
import type {
  ActiveCue,
  AudioChannel,
  AudioCueCategory,
  AudioCueOptions,
  AudioModule,
  CueDirectionWord,
  PaceModule,
} from "./pace-audio/types.js";
import type {
  CanvasArea,
  OutlineStyle,
  VisualModule,
  VisualPass,
  VisualTagRole,
} from "./visual/types.js";
import { Visual } from "./visual/visual.js";

/** What the game draws with (see `SuperAble.attach`). */
export interface GameView {
  renderer?: WebGLRenderer | undefined;
  scene?: Scene | undefined;
  /** The camera the player looks through: sound directions and outlines are measured from it. */
  camera?: Camera | undefined;
}

/** Everything can be left out: a game that has no renderer yet calls `attach` when it has. */
export interface SuperAbleOptions extends GameView {
  /** Log SDK lifecycle messages to the console (default: `false`). */
  debug?: boolean | undefined;
  /**
   * The name under which the settings are saved in `localStorage`. Give each game its own when
   * several share one web address, so that they do not share the player's keys.
   */
  storageKey?: string | undefined;
  /** Webcam head-tracking: where to load its files from, if the game hosts them itself. */
  headTracking?: HeadTrackingOptions | undefined;
}

/** Only one SuperAble instance may own the page (one settings store, one set of cues). */
const ACTIVE_INSTANCE = Symbol.for("superable.activeInstance");
type InstanceRegistry = { [ACTIVE_INSTANCE]?: SuperAble };

/** Frozen once: what a game's menu needs to offer the presets. */
const PRESETS: ReadonlyArray<PresetInfo> = Object.freeze(
  PRESET_DEFINITIONS.map((preset) => Object.freeze({ ...preset }))
);

/**
 * Public API of the SDK. This class and the exported types below are the whole public
 * surface: everything else in the package is internal and may change without notice.
 *
 * SuperAble draws nothing and adds nothing to the page: it holds the player's accessibility
 * settings and the accessibility rules, and the game builds its own menus, captions and
 * markers, in its own style, from this API.
 */
export class SuperAble {
  /** SDK version, read from package.json at build time. */
  public readonly version: string = PACKAGE_VERSION;
  /** The scene in use: assign another one when the game switches scenes. */
  public scene: Scene | null;
  /** The camera the player looks through: assign another one when the game switches cameras. */
  public camera: Camera | null;
  /**
   * The player's character, in a game seen from outside or from above: sound directions are
   * then measured from it. Null (the default): from the camera.
   */
  public listener: Object3D | null = null;
  /** Slow motion and global pause: scale your frame delta with `pace.getDelta()`. */
  public readonly pace: PaceModule;
  /** Volume channels, captions and sound radar: report sounds with `audio.emitCue()`. */
  public readonly audio: AudioModule;
  /**
   * Game actions on keyboard, gamepad and head movements (webcam), with remapping,
   * hold-to-toggle, anti-mashing, one-switch scanning and eye-gaze mode: `input.defineActions()`.
   */
  public readonly input: InputModule;
  /**
   * Colour filter, brightness, contrast, flash limiter and outlines around tagged objects:
   * draw with `render()`, or see `visual.applyToCanvas()` and `visual.getPasses()`.
   */
  public readonly visual: VisualModule;

  private readonly store: ConfigStore;
  private readonly cues: AudioCues;
  private readonly inputAdapter: InputAdapter;
  private readonly visualModule: Visual;
  private readonly debug: boolean;
  private currentRenderer: WebGLRenderer | null;
  private disposed = false;

  constructor({
    renderer,
    scene,
    camera,
    debug = false,
    storageKey = STORAGE_KEY,
    headTracking,
  }: SuperAbleOptions = {}) {
    this.currentRenderer = renderer ?? null;
    this.scene = scene ?? null;
    this.camera = camera ?? null;
    this.debug = debug;

    const registry = globalThis as InstanceRegistry;
    const previous = registry[ACTIVE_INSTANCE];
    if (previous && !previous.disposed) {
      console.warn(
        "[SuperAble] A previous instance was still active and has been disposed. " +
          "Call dispose() before creating a new SuperAble instance."
      );
      previous.dispose();
    }
    registry[ACTIVE_INSTANCE] = this;

    this.store = new ConfigStore(storageKey);
    this.pace = new Pace(this.store);
    this.cues = new AudioCues(this.store, this);
    this.audio = this.cues;
    // Eye-gaze mode measures the pointer against the game canvas.
    this.inputAdapter = new InputAdapter(
      this.store,
      () => {
        const canvas: unknown = this.renderer?.domElement;
        return typeof Element !== "undefined" && canvas instanceof Element ? canvas : null;
      },
      headTracking ?? {}
    );
    this.input = this.inputAdapter;
    this.visualModule = new Visual(this.store, this);
    this.visual = this.visualModule;

    this.log("SDK initialized");
  }

  /** The renderer in use, or null until the game has given one (see `attach`). */
  public get renderer(): WebGLRenderer | null {
    return this.currentRenderer;
  }

  /**
   * Gives SuperAble the renderer, scene and camera, or new ones: what is left out stays. For
   * games that start SuperAble before they can draw (settings, input and tagged objects work
   * from the start), and for those that make a new renderer later.
   */
  public attach({ renderer, scene, camera }: GameView): void {
    if (renderer && renderer !== this.currentRenderer) {
      // Its graphics memory belongs to the renderer that is going away.
      this.visualModule.forgetRenderer();
      this.currentRenderer = renderer;
    }
    this.scene = scene ?? this.scene;
    this.camera = camera ?? this.camera;
  }

  /** Current settings as a frozen snapshot (cheap: safe to read every frame). */
  public getConfig(): DeepReadonly<A11yConfig> {
    return this.store.get();
  }

  /** Merges a partial patch into the settings. `presets` flags apply their full preset. */
  public updateConfig(patch: DeepPartial<A11yConfig>): void {
    this.store.update(patch);
  }

  /**
   * Enables/disables a preset; disabling restores the values it replaced. A preset that is
   * not available yet (see `getPresets`) stays off.
   */
  public togglePreset(presetId: PresetId, force?: boolean): void {
    this.store.togglePreset(presetId, force);
  }

  /** The presets, in menu order, with their name, description and availability. */
  public getPresets(): ReadonlyArray<PresetInfo> {
    return PRESETS;
  }

  /** What every numeric setting accepts (min, max, step), for the game's sliders and steppers. */
  public getRanges(): SettingRanges {
    return SETTING_RANGES;
  }

  /**
   * Draws the scene with the player's visual settings (colour filter, brightness, contrast,
   * flash limiter, outlines): call it in place of `renderer.render(scene, camera)`. With
   * those settings off it is that same call. Games that draw their frame in their own way
   * keep doing so, and call `visual.applyToCanvas()` after it.
   */
  public render(): void {
    this.visualModule.render();
  }

  /** Restores every setting to its default value. A paused game stays paused. */
  public resetConfig(): void {
    this.store.reset();
  }

  /** Calls `listener` after every settings change (not when nothing changed). Returns an unsubscribe function. */
  public subscribe(listener: ConfigListener): () => void {
    return this.store.subscribe(listener);
  }

  /** Stops the SDK: forgets active cues, removes its listeners, frees its graphics memory. Settings stay saved. */
  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.cues.dispose();
    this.inputAdapter.dispose();
    this.visualModule.dispose();
    this.store.dispose();

    const registry = globalThis as InstanceRegistry;
    if (registry[ACTIVE_INSTANCE] === this) {
      delete registry[ACTIVE_INSTANCE];
    }
    this.log("SDK disposed");
  }

  private log(message: string): void {
    if (this.debug) {
      console.info(`[SuperAble] ${message}`);
    }
  }
}

export type {
  ActionDefinition,
  ActionInfo,
  ActiveCue,
  AudioChannel,
  AudioCueCategory,
  AudioCueOptions,
  AudioModule,
  CanvasArea,
  CueDirectionWord,
  DwellState,
  HeadTrackingOptions,
  HeadTrackingState,
  HeadTrackingStatus,
  InputModule,
  OnScreenActions,
  OutlineStyle,
  PaceModule,
  VisualModule,
  VisualPass,
  VisualTagRole,
  A11yConfig,
  A11yInputConfig,
  A11yPaceAudioConfig,
  A11yPresetsConfig,
  A11yUiConfig,
  A11yVisualConfig,
  ColorblindMode,
  ConfigListener,
  DeepPartial,
  DeepReadonly,
  PresetId,
  PresetInfo,
  SettingRange,
  SettingRanges,
};
