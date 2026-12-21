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
  AudioChannel,
  AudioCueCategory,
  AudioCueOptions,
  AudioModule,
  CueCategoryStyle,
  CueStyle,
  ColorblindMode,
  ConfigListener,
  DeepPartial,
  DeepReadonly,
  MenuPosition,
  PaceModule,
  PresetId,
  SuperAble,
  SuperAbleOptions,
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
    expectTypeOf<SuperAbleOptions["menuShortcut"]>().toEqualTypeOf<string | false | undefined>();
    expectTypeOf<A11yConfig["presets"]>().toEqualTypeOf<A11yPresetsConfig>();
    expectTypeOf<A11yConfig["ui"]>().toEqualTypeOf<A11yUiConfig>();
    expectTypeOf<A11yConfig["paceAudio"]>().toEqualTypeOf<A11yPaceAudioConfig>();
    expectTypeOf<A11yConfig["input"]>().toEqualTypeOf<A11yInputConfig>();
    expectTypeOf<A11yConfig["visual"]>().toEqualTypeOf<A11yVisualConfig>();
    expectTypeOf<A11yUiConfig["menuPosition"]>().toEqualTypeOf<MenuPosition>();
    expectTypeOf<A11yVisualConfig["colorblindMode"]>().toEqualTypeOf<ColorblindMode>();
    expectTypeOf<keyof A11yPresetsConfig>().toEqualTypeOf<PresetId>();
    expectTypeOf<ConfigListener>().parameter(0).toEqualTypeOf<DeepReadonly<A11yConfig>>();
    expectTypeOf<{ ui: { uiScale: number } }>().toExtend<DeepPartial<A11yConfig>>();
    expectTypeOf<SuperAble["pace"]>().toEqualTypeOf<PaceModule>();
    expectTypeOf<SuperAble["audio"]>().toEqualTypeOf<AudioModule>();
    expectTypeOf<AudioModule["getGain"]>().parameter(0).toEqualTypeOf<AudioChannel>();
    expectTypeOf<AudioModule["emitCue"]>().parameter(0).toEqualTypeOf<AudioCueOptions>();
    expectTypeOf<AudioCueOptions["category"]>().toEqualTypeOf<AudioCueCategory>();
    expectTypeOf<AudioCueOptions["speaker"]>().toEqualTypeOf<string | undefined>();
    expectTypeOf<AudioCueOptions["durationMs"]>().toEqualTypeOf<number | undefined>();
    expectTypeOf<AudioModule["setCueStyle"]>().parameter(0).toEqualTypeOf<CueStyle>();
    expectTypeOf<NonNullable<CueStyle["categories"]>["danger"]>().toEqualTypeOf<
      CueCategoryStyle | undefined
    >();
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
