import type { Camera, Scene, WebGLRenderer } from "three";
import { STORAGE_KEY, createDefaultConfig } from "./core/defaults.js";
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
  MenuPosition,
  PresetId,
} from "./core/types.js";
import { AccessibleMenu } from "./ui/AccessibleMenu.js";

export interface SuperAbleOptions {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: Camera;
  container?: HTMLElement;
}

export class SuperAble {
  public readonly version = "0.1.0-alpha";
  public readonly renderer: WebGLRenderer;
  public readonly scene: Scene;
  public readonly camera: Camera;
  public readonly container: HTMLElement | undefined;
  public readonly store: ConfigStore;

  private readonly menu: AccessibleMenu | null;
  private disposed = false;

  constructor({ renderer, scene, camera, container }: SuperAbleOptions) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.container = container;

    this.store = new ConfigStore(STORAGE_KEY);
    this.menu =
      typeof document !== "undefined"
        ? new AccessibleMenu({
            store: this.store,
            version: this.version,
            container: this.container,
          })
        : null;

    console.log("[SuperAble] SDK initialized");
  }

  public getConfig(): Readonly<A11yConfig> {
    return this.store.get();
  }

  public updateConfig(patch: DeepPartial<A11yConfig>): void {
    this.store.update(patch);
  }

  public togglePreset(presetId: PresetId, force?: boolean): void {
    this.store.togglePreset(presetId, force);
  }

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

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.menu?.dispose();
  }
}

export { ConfigStore, STORAGE_KEY, createDefaultConfig };
export type {
  A11yConfig,
  A11yInputConfig,
  A11yPaceAudioConfig,
  A11yPresetsConfig,
  A11yUiConfig,
  A11yVisualConfig,
  ColorblindMode,
  ConfigListener,
  DeepPartial,
  MenuPosition,
  PresetId,
};
