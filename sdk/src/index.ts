import type { Camera, Scene, WebGLRenderer } from "three";
import { version as PACKAGE_VERSION } from "../package.json";
import { STORAGE_KEY } from "./core/defaults.js";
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
  MenuPosition,
  PresetId,
} from "./core/types.js";
import { CueOverlay } from "./pace-audio/CueOverlay.js";
import { AudioCues } from "./pace-audio/audio.js";
import { Pace } from "./pace-audio/pace.js";
import { CUE_STYLES } from "./pace-audio/styles.js";
import type {
  AudioChannel,
  AudioCueCategory,
  AudioCueOptions,
  AudioModule,
  CueCategoryStyle,
  CueStyle,
  PaceModule,
} from "./pace-audio/types.js";
import { AccessibleMenu } from "./ui/AccessibleMenu.js";
import { DEFAULT_MENU_SHORTCUT } from "./ui/shortcut.js";

export interface SuperAbleOptions {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: Camera;
  /** DOM container for the Shadow DOM overlay (defaults to `document.body`). */
  container?: HTMLElement | undefined;
  /**
   * Keyboard shortcut that opens/closes the accessibility menu from anywhere, even
   * during Pointer Lock. Format: optional modifiers (`Alt`, `Ctrl`, `Shift`, `Meta`)
   * plus a `KeyboardEvent.code`, joined by `+`. Default: `"Alt+KeyA"`. `false` disables it.
   */
  menuShortcut?: string | false | undefined;
  /** Log SDK lifecycle messages and integration hints to the console (default: `false`). */
  debug?: boolean | undefined;
}

/** Only one SuperAble instance may own the page (one menu, one set of listeners). */
const ACTIVE_INSTANCE = Symbol.for("superable.activeInstance");
type InstanceRegistry = { [ACTIVE_INSTANCE]?: SuperAble };

/**
 * Public API of the SDK. This class and the exported types below are the whole public
 * surface: everything else in the package is internal and may change without notice.
 */
export class SuperAble {
  /** SDK version, read from package.json at build time. */
  public readonly version: string = PACKAGE_VERSION;
  public readonly renderer: WebGLRenderer;
  public readonly scene: Scene;
  public readonly camera: Camera;
  public readonly container: HTMLElement | undefined;
  /** Slow motion and global pause: scale your frame delta with `pace.getDelta()`. */
  public readonly pace: PaceModule;
  /**
   * Volume channels, captions and sound radar: report sounds with `audio.emitCue()` and
   * make the cues fit your game with `audio.setCueStyle()`.
   */
  public readonly audio: AudioModule;

  private readonly store: ConfigStore;
  private readonly menu: AccessibleMenu | null;
  private readonly cues: CueOverlay | null;
  private readonly debug: boolean;
  private disposed = false;

  constructor({
    renderer,
    scene,
    camera,
    container,
    menuShortcut = DEFAULT_MENU_SHORTCUT,
    debug = false,
  }: SuperAbleOptions) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.container = container;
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

    this.store = new ConfigStore(STORAGE_KEY);
    this.menu =
      typeof document !== "undefined"
        ? new AccessibleMenu({
            store: this.store,
            version: this.version,
            container: this.container,
            shortcut: menuShortcut,
          })
        : null;
    this.cues = this.menu
      ? new CueOverlay(this.menu.mountLayer("sa-cues", CUE_STYLES), camera, this.store)
      : null;
    this.pace = new Pace(this.store);
    this.audio = new AudioCues(this.store, this.cues, debug);

    this.log("SDK initialized");
  }

  /** Current settings as a frozen snapshot (cheap: safe to read every frame). */
  public getConfig(): DeepReadonly<A11yConfig> {
    return this.store.get();
  }

  /** Merges a partial patch into the settings. `presets` flags apply their full preset. */
  public updateConfig(patch: DeepPartial<A11yConfig>): void {
    this.store.update(patch);
  }

  /** Enables/disables a preset; disabling restores the values it replaced. */
  public togglePreset(presetId: PresetId, force?: boolean): void {
    this.store.togglePreset(presetId, force);
  }

  /** Restores every setting to its default value. */
  public resetConfig(): void {
    this.store.reset();
  }

  /** Calls `listener` after every settings change. Returns an unsubscribe function. */
  public subscribe(listener: ConfigListener): () => void {
    return this.store.subscribe(listener);
  }

  public openMenu(): void {
    this.menu?.open();
  }

  public closeMenu(): void {
    this.menu?.close();
  }

  public toggleMenu(): void {
    this.menu?.toggle();
  }

  public isMenuOpen(): boolean {
    return this.menu?.isOpen() ?? false;
  }

  /** Removes the overlay and every listener the SDK added to the page. */
  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.cues?.dispose();
    this.menu?.dispose();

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
  AudioChannel,
  AudioCueCategory,
  AudioCueOptions,
  AudioModule,
  CueCategoryStyle,
  CueStyle,
  PaceModule,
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
  MenuPosition,
  PresetId,
};
