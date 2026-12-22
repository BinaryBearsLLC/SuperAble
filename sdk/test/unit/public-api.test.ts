import type { Object3D } from "three";
import type { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { describe, expect, expectTypeOf, it } from "vitest";
import { version } from "../../package.json";
import * as publicApi from "../../src/index.js";
import type {
  A11yConfig,
  A11yInputConfig,
  A11yPaceAudioConfig,
  A11yPresetsConfig,
  A11yUiConfig,
  A11yVisualConfig,
  ActionDefinition,
  ActionInfo,
  DwellState,
  ActiveCue,
  AudioChannel,
  AudioCueCategory,
  AudioCueOptions,
  AudioModule,
  ColorblindMode,
  ConfigListener,
  CueDirectionWord,
  DeepPartial,
  DeepReadonly,
  HeadTrackingOptions,
  HeadTrackingState,
  HeadTrackingStatus,
  InputModule,
  OnScreenActions,
  OutlineStyle,
  PaceModule,
  PresetId,
  PresetInfo,
  SuperAble,
  SuperAbleOptions,
  VisualModule,
  VisualPass,
  VisualTagRole,
} from "../../src/index.js";

/**
 * Guards the public surface documented in docs/SPEC.md. If this fails, an export was
 * added or removed: update docs/SPEC.md (and get the API change approved) first.
 */
describe("public API", () => {
  it("exposes only the SuperAble class at runtime", () => {
    expect(Object.keys(publicApi).sort()).toEqual(["SuperAble"]);
  });

  it("exports the documented types", () => {
    expectTypeOf<keyof SuperAbleOptions>().toEqualTypeOf<
      "renderer" | "scene" | "camera" | "debug" | "headTracking"
    >();
    expectTypeOf<A11yConfig["presets"]>().toEqualTypeOf<A11yPresetsConfig>();
    expectTypeOf<A11yConfig["ui"]>().toEqualTypeOf<A11yUiConfig>();
    expectTypeOf<A11yConfig["paceAudio"]>().toEqualTypeOf<A11yPaceAudioConfig>();
    expectTypeOf<A11yConfig["input"]>().toEqualTypeOf<A11yInputConfig>();
    expectTypeOf<A11yConfig["visual"]>().toEqualTypeOf<A11yVisualConfig>();
    expectTypeOf<keyof A11yUiConfig>().toEqualTypeOf<"uiScale" | "readableFont">();
    expectTypeOf<A11yVisualConfig["colorblindMode"]>().toEqualTypeOf<ColorblindMode>();
    expectTypeOf<keyof A11yPresetsConfig>().toEqualTypeOf<PresetId>();
    expectTypeOf<ConfigListener>().parameter(0).toEqualTypeOf<DeepReadonly<A11yConfig>>();
    expectTypeOf<{ ui: { uiScale: number } }>().toExtend<DeepPartial<A11yConfig>>();
    expectTypeOf<SuperAble["pace"]>().toEqualTypeOf<PaceModule>();
    expectTypeOf<SuperAble["audio"]>().toEqualTypeOf<AudioModule>();
    expectTypeOf<AudioModule["getGain"]>().parameter(0).toEqualTypeOf<AudioChannel>();
    expectTypeOf<AudioChannel>().toEqualTypeOf<"master" | "sfx" | "music" | "voice">();
    expectTypeOf<AudioModule["emitCue"]>().parameter(0).toEqualTypeOf<AudioCueOptions>();
    expectTypeOf<AudioCueOptions["category"]>().toEqualTypeOf<AudioCueCategory>();
    expectTypeOf<AudioCueOptions["speaker"]>().toEqualTypeOf<string | undefined>();
    expectTypeOf<AudioCueOptions["durationMs"]>().toEqualTypeOf<number | undefined>();
    expectTypeOf<AudioModule["getCues"]>().returns.toEqualTypeOf<ReadonlyArray<ActiveCue>>();
    expectTypeOf<NonNullable<ActiveCue["direction"]>["word"]>().toEqualTypeOf<CueDirectionWord>();
    expectTypeOf<SuperAble["getPresets"]>().returns.toEqualTypeOf<ReadonlyArray<PresetInfo>>();
    expectTypeOf<SuperAble["input"]>().toEqualTypeOf<InputModule>();
    expectTypeOf<InputModule["defineActions"]>()
      .parameter(0)
      .toEqualTypeOf<Readonly<Record<string, ActionDefinition>>>();
    expectTypeOf<InputModule["getActions"]>().returns.toEqualTypeOf<ReadonlyArray<ActionInfo>>();
    expectTypeOf<InputModule["captureKey"]>().returns.toEqualTypeOf<Promise<string | null>>();
    expectTypeOf<
      InputModule["getOnScreenActions"]
    >().returns.toEqualTypeOf<OnScreenActions | null>();
    expectTypeOf<OnScreenActions["actions"]>().toEqualTypeOf<ReadonlyArray<ActionInfo>>();
    expectTypeOf<InputModule["getDwell"]>().returns.toEqualTypeOf<DwellState | null>();
    expectTypeOf<InputModule["isPointerLockAllowed"]>().returns.toEqualTypeOf<boolean>();
    expectTypeOf<PresetInfo["id"]>().toEqualTypeOf<PresetId>();
    expectTypeOf<SuperAbleOptions["headTracking"]>().toEqualTypeOf<
      HeadTrackingOptions | undefined
    >();
    expectTypeOf<keyof HeadTrackingOptions>().toEqualTypeOf<"wasmUrl" | "modelUrl">();
    expectTypeOf<InputModule["getHeadTracking"]>().returns.toEqualTypeOf<HeadTrackingState>();
    expectTypeOf<HeadTrackingState["status"]>().toEqualTypeOf<HeadTrackingStatus>();
    expectTypeOf<HeadTrackingStatus>().toEqualTypeOf<
      "off" | "starting" | "on" | "denied" | "no-camera" | "error"
    >();
    expectTypeOf<HeadTrackingState["stream"]>().toEqualTypeOf<MediaStream | null>();
    expectTypeOf<InputModule["calibrateHead"]>().returns.toEqualTypeOf<void>();
    expectTypeOf<SuperAble["visual"]>().toEqualTypeOf<VisualModule>();
    expectTypeOf<SuperAble["render"]>().returns.toEqualTypeOf<void>();
    expectTypeOf<VisualModule["tag"]>().parameter(0).toEqualTypeOf<Object3D>();
    expectTypeOf<VisualModule["tag"]>().parameter(1).toEqualTypeOf<VisualTagRole>();
    expectTypeOf<VisualTagRole>().toEqualTypeOf<"enemy" | "interactive" | "goal">();
    expectTypeOf<VisualModule["getPasses"]>().returns.toEqualTypeOf<ReadonlyArray<VisualPass>>();
    expectTypeOf<VisualModule["shouldReduceMotion"]>().returns.toEqualTypeOf<boolean>();
    expectTypeOf<VisualModule["getOutlineStyle"]>().returns.toEqualTypeOf<OutlineStyle>();
    expectTypeOf<OutlineStyle["colors"]>().toEqualTypeOf<Readonly<Record<VisualTagRole, string>>>();
    expectTypeOf<OutlineStyle["width"]>().toEqualTypeOf<number>();
    // A game's EffectComposer takes the pass as it is: composer.addPass(pass).
    expectTypeOf<VisualPass>().toExtend<Parameters<EffectComposer["addPass"]>[0]>();
  });

  it("has no menu methods: the game builds its own UI", () => {
    const methods = Object.getOwnPropertyNames(publicApi.SuperAble.prototype).sort();
    expect(methods).toEqual([
      "constructor",
      "dispose",
      "getConfig",
      "getPresets",
      "log",
      "render",
      "resetConfig",
      "subscribe",
      "togglePreset",
      "updateConfig",
    ]);
  });

  it("reports the version from package.json", () => {
    const sdk = new publicApi.SuperAble({
      renderer: {} as SuperAbleOptions["renderer"],
      scene: {} as SuperAbleOptions["scene"],
      camera: {} as SuperAbleOptions["camera"],
    });

    expect(sdk.version).toBe(version);
    sdk.dispose();
  });
});
