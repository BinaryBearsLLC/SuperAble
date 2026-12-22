import {
  FloatType,
  HalfFloatType,
  LinearFilter,
  NearestFilter,
  UnsignedByteType,
  Vector2,
  WebGLRenderTarget,
} from "three";
import type { Texture, WebGLRenderer } from "three";
import { FLASH_COLUMNS, FLASH_ROWS } from "./flash.js";
import type { ScreenDraw } from "./screen.js";
import { createShader, setDefines, setUniform } from "./screen.js";
import {
  BLOCK,
  BLOCKS_SHADER,
  COPY_SHADER,
  REGIONS_SHADER,
  SHARE_SHADER,
  SHOWN_SHADER,
  SOFT_SHARE_SHADER,
  STATE_SHADER,
} from "./shaders.js";

type Pair = [WebGLRenderTarget, WebGLRenderTarget];

interface Targets {
  /** Levels each pixel showed at the last frame, and room for this frame's. */
  shown: Pair;
  blocks: WebGLRenderTarget;
  regions: WebGLRenderTarget;
  state: Pair;
  /** How much of its rise each region may show, and the same without hard borders. */
  share: WebGLRenderTarget;
  softShare: WebGLRenderTarget;
}

/** What the composite needs to limit a pixel. */
export interface LimiterResult {
  readonly shown: Texture;
  readonly share: Texture;
  readonly shareScale: Vector2;
}

/**
 * Flash limiter on the graphics card: measures the picture region by region, applies the rules
 * of flash.ts, and remembers what was shown. Everything stays on the card: nothing is read back.
 */
export class FlashLimiter {
  private targets: Targets | null = null;
  private lastFrameAt = 0;
  /** The next frame is the first one: it is shown as it is. */
  private restart = true;
  private readonly size = new Vector2(0, 0);
  private readonly shareScale = new Vector2(1, 1);

  private readonly blocks;
  private readonly regions;
  private readonly share;
  private readonly state;
  private readonly softShare;
  private readonly shown;
  private readonly copy;

  /** `grade`: the uniforms of the colour filter, brightness and contrast, shared by the pass. */
  constructor(grade: Record<string, { value: unknown }>) {
    this.blocks = createShader(BLOCKS_SHADER, {
      ...grade,
      tDiffuse: { value: null },
      tShown: { value: null },
      uSize: { value: this.size },
    });
    this.regions = createShader(REGIONS_SHADER, {
      tBlocks: { value: null },
      uBlocks: { value: new Vector2(1, 1) },
      uSize: { value: this.size },
    });
    const state = { tRegions: { value: null }, tState: { value: null }, uSeconds: { value: 0 } };
    this.share = createShader(SHARE_SHADER, { ...state, uRegions: { value: new Vector2(1, 1) } });
    this.state = createShader(STATE_SHADER, {
      ...state,
      tShare: { value: null },
      uReset: { value: 1 },
    });
    this.softShare = createShader(SOFT_SHARE_SHADER, {
      tShare: { value: null },
      uReset: { value: 1 },
    });
    this.shown = createShader(SHOWN_SHADER, {
      ...grade,
      tDiffuse: { value: null },
      tShown: { value: null },
      tShare: { value: null },
      uShareScale: { value: this.shareScale },
    });
    this.copy = createShader(COPY_SHADER, { tDiffuse: { value: null } });
  }

  /** Whether this graphics card can hold the limiter's state. */
  public static isSupported(renderer: WebGLRenderer): boolean {
    return (
      renderer.extensions.has("EXT_color_buffer_float") ||
      renderer.extensions.has("EXT_color_buffer_half_float")
    );
  }

  /** Forgets what was shown: the next frame is taken as it is. */
  public reset(): void {
    this.restart = true;
  }

  /** Looks at the picture `input` that is about to be shown, `time` in ms. */
  public update(
    renderer: WebGLRenderer,
    draw: ScreenDraw,
    input: Texture,
    width: number,
    height: number,
    time: number,
    contrast: boolean
  ): LimiterResult {
    const targets = this.prepare(renderer, draw, width, height);
    const seconds = Math.max(0, time - this.lastFrameAt) / 1000;
    this.lastFrameAt = time;
    const gradeDefines: Record<string, string> = contrast ? { SA_CONTRAST: "" } : {};
    setDefines(this.blocks, gradeDefines);
    setDefines(this.shown, gradeDefines);

    const [shownBefore, shownNow] = targets.shown;
    setUniform(this.blocks, "tDiffuse", input);
    setUniform(this.blocks, "tShown", shownBefore.texture);
    draw(this.blocks, targets.blocks);

    setUniform(this.regions, "tBlocks", targets.blocks.texture);
    draw(this.regions, targets.regions);

    // The regions, their state and the time are shared by the next two shaders.
    const [stateBefore, stateNow] = targets.state;
    setUniform(this.state, "tRegions", targets.regions.texture);
    setUniform(this.state, "tState", stateBefore.texture);
    setUniform(this.state, "uSeconds", seconds);
    draw(this.share, targets.share);
    setUniform(this.state, "tShare", targets.share.texture);
    setUniform(this.state, "uReset", this.restart ? 1 : 0);
    draw(this.state, stateNow);

    // The first frame is shown as it is: nothing is known yet that it could be a flash of.
    setUniform(this.softShare, "tShare", targets.share.texture);
    setUniform(this.softShare, "uReset", this.restart ? 1 : 0);
    draw(this.softShare, targets.softShare);
    // While the graphics card is lost nothing is remembered: the first frame after it counts.
    this.restart = renderer.getContext().isContextLost();

    setUniform(this.shown, "tDiffuse", input);
    setUniform(this.shown, "tShown", shownBefore.texture);
    setUniform(this.shown, "tShare", targets.softShare.texture);
    draw(this.shown, shownNow);

    targets.shown = [shownNow, shownBefore];
    targets.state = [stateNow, stateBefore];
    return {
      shown: shownBefore.texture,
      share: targets.softShare.texture,
      shareScale: this.shareScale,
    };
  }

  /** Frees the graphics memory; the limiter starts afresh if it is used again. */
  public dispose(): void {
    if (this.targets) {
      const { shown, blocks, regions, state, share, softShare } = this.targets;
      for (const target of [...shown, blocks, regions, ...state, share, softShare]) {
        target.dispose();
      }
      this.targets = null;
    }
    for (const material of [
      this.blocks,
      this.regions,
      this.share,
      this.state,
      this.softShare,
      this.shown,
      this.copy,
    ]) {
      material.dispose();
    }
    this.size.set(0, 0);
    this.restart = true;
  }

  private prepare(
    renderer: WebGLRenderer,
    draw: ScreenDraw,
    width: number,
    height: number
  ): Targets {
    if (this.targets && this.size.x === width && this.size.y === height) {
      return this.targets;
    }
    this.size.set(width, height);
    const blocksX = Math.ceil(width / BLOCK);
    const blocksY = Math.ceil(height / BLOCK);
    const perRegionX = Math.ceil(blocksX / FLASH_COLUMNS);
    const perRegionY = Math.ceil(blocksY / FLASH_ROWS);
    setUniform(this.regions, "uBlocks", new Vector2(blocksX, blocksY));
    // On small pictures the last regions can lie wholly outside of it.
    setUniform(
      this.share,
      "uRegions",
      new Vector2(Math.ceil(blocksX / perRegionX), Math.ceil(blocksY / perRegionY))
    );
    setDefines(this.regions, {
      SA_BLOCKS_X: String(perRegionX),
      SA_BLOCKS_Y: String(perRegionY),
    });
    this.shareScale.set(
      width / (perRegionX * BLOCK * FLASH_COLUMNS),
      height / (perRegionY * BLOCK * FLASH_ROWS)
    );

    // Averages need more than 8 bits; the levels per pixel are packed into plain bytes.
    const type = renderer.extensions.has("EXT_color_buffer_float") ? FloatType : HalfFloatType;
    const old = this.targets;
    const createShown = (): WebGLRenderTarget => createTarget(width, height, UnsignedByteType);
    const targets: Targets = {
      shown: [createShown(), createShown()],
      blocks: createTarget(blocksX, blocksY, type),
      regions: old?.regions ?? createTarget(FLASH_COLUMNS, FLASH_ROWS, type),
      state: old?.state ?? [
        createTarget(FLASH_COLUMNS, FLASH_ROWS * 2, type),
        createTarget(FLASH_COLUMNS, FLASH_ROWS * 2, type),
      ],
      share: old?.share ?? createTarget(FLASH_COLUMNS, FLASH_ROWS, type),
      softShare: old?.softShare ?? createTarget(FLASH_COLUMNS, FLASH_ROWS, HalfFloatType, true),
    };
    if (old) {
      // Another canvas size in the middle of the game: what was shown still counts.
      setUniform(this.copy, "tDiffuse", old.shown[0].texture);
      draw(this.copy, targets.shown[0]);
      old.shown.forEach((target) => {
        target.dispose();
      });
      old.blocks.dispose();
    }
    this.targets = targets;
    return targets;
  }
}

function createTarget(
  width: number,
  height: number,
  type: typeof FloatType | typeof HalfFloatType | typeof UnsignedByteType,
  smooth = false
): WebGLRenderTarget {
  const filter = smooth ? LinearFilter : NearestFilter;
  return new WebGLRenderTarget(width, height, {
    type,
    minFilter: filter,
    magFilter: filter,
    depthBuffer: false,
  });
}
