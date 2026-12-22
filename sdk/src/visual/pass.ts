import {
  Color,
  DataTexture,
  Matrix3,
  NearestFilter,
  NoToneMapping,
  UnsignedByteType,
  Vector2,
  Vector3,
  WebGLRenderTarget,
} from "three";
import type { ShaderMaterial, Texture, Vector4, WebGLRenderer } from "three";
import type { A11yVisualConfig, DeepReadonly } from "../core/types.js";
import { getColorMatrix, getEdgeColor, parseColor, toLinear } from "./color.js";
import { FlashLimiter } from "./limiter.js";
import { ROLES, TagMask } from "./mask.js";
import type { PassHost } from "./mask.js";
import type { ScreenDraw } from "./screen.js";
import { createShader, ScreenTriangle, setDefines, setUniform } from "./screen.js";
import { COMPOSITE_SHADER, SPREAD_SHADER } from "./shaders.js";
import type { CanvasArea, OutlineStyle, VisualPass } from "./types.js";

/** Width of the contrasting edge next to an outline, in CSS pixels. */
const EDGE_WIDTH = 1.5;
/** Widest outline in pixels of the picture (8 CSS pixels on a very dense screen, and its edge). */
const MAX_REACH = 64;

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/**
 * SuperAble's post-processing pass: colour filter, brightness, contrast, flash limiter and
 * outlines around tagged objects. It takes the finished picture, as it would be on the canvas,
 * and gives it back with the player's settings: `SuperAble.render()` hands it a copy of the
 * canvas, an `EffectComposer` its last buffer.
 *
 * Cost: one full-screen draw; two more (and a few tiny ones) for the flash limiter; for the
 * outlines one more, and two draws of the scene without its shading. Only what is on is drawn.
 */
export class SuperAblePass implements VisualPass {
  public readonly isPass = true;
  public enabled = false;
  public needsSwap = true;
  public clear = false;
  public renderToScreen = false;

  private readonly triangle = new ScreenTriangle();
  private readonly colorMatrix = new Matrix3();
  private readonly texel = new Vector2(1, 1);
  private readonly grade: Record<string, { value: unknown }> = {
    uColorMatrix: { value: this.colorMatrix },
    uBrightness: { value: 1 },
    uContrast: { value: 1 },
  };
  private readonly lineColors = ROLES.map(() => new Vector3());
  private readonly edgeColors = ROLES.map(() => new Vector3());
  private readonly composite: ShaderMaterial = createShader(COMPOSITE_SHADER, {
    ...this.grade,
    tDiffuse: { value: null },
    tShown: { value: null },
    tShare: { value: null },
    tWhole: { value: null },
    tSpread: { value: null },
    uTexel: { value: this.texel },
    uWidth: { value: 3 },
    uEdgeWidth: { value: EDGE_WIDTH },
    uLine: { value: this.lineColors },
    uEdge: { value: this.edgeColors },
  });
  private readonly spread: ShaderMaterial = createShader(SPREAD_SHADER, {
    tMask: { value: null },
    uTexel: { value: this.texel },
  });

  private readonly limiter = new FlashLimiter(this.grade);
  private readonly mask: TagMask;
  private spreadTarget: WebGLRenderTarget | null = null;
  /** Stands in for the outlines when no tagged object is on show. */
  private nothingNear: DataTexture | null = null;
  private readonly gameSize = new Vector2();
  private readonly clearColor = new Color();

  private flash = false;
  private flashSupported: boolean | undefined;
  private outline = false;
  private contrast = false;
  private width = 3;
  private warnedAboutOrder = false;

  constructor(private readonly host: PassHost) {
    this.mask = new TagMask(host);
  }

  /** Takes the player's settings, the outline style and the number of tagged objects in. */
  public update(visual: DeepReadonly<A11yVisualConfig>, style: OutlineStyle): void {
    this.colorMatrix.set(...getColorMatrix(visual.colorblindMode));
    this.grade.uBrightness!.value = visual.brightness;
    this.grade.uContrast!.value = visual.contrast;
    this.contrast = visual.contrast !== 1;
    this.flash = visual.antiFlashEnabled && this.flashSupported !== false;
    if (!this.flash) {
      // Turned on again later, the limiter starts from what is on screen then.
      this.limiter.reset();
    }
    this.outline = visual.highContrastOutline && this.host.tags.size > 0;
    this.width = style.width;
    ROLES.forEach((role, index) => {
      const color = parseColor(style.colors[role]) ?? [1, 1, 1];
      this.lineColors[index]?.set(...toLinear(color));
      this.edgeColors[index]?.set(...getEdgeColor(color));
    });
    this.enabled =
      visual.colorblindMode !== "none" ||
      visual.brightness !== 1 ||
      this.contrast ||
      this.flash ||
      this.outline;
  }

  /** Nothing to do: the pass follows the size of the picture it is given. */
  public setSize(): void {
    return;
  }

  /** EffectComposer entry point: `readBuffer` holds the finished picture. */
  public render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget
  ): void {
    if (!this.renderToScreen && !this.warnedAboutOrder) {
      this.warnedAboutOrder = true;
      console.warn(
        "[SuperAble] The player's visual settings apply to the finished picture: add " +
          "visual.getPasses() to your EffectComposer last, after OutputPass."
      );
    }
    this.draw(
      renderer,
      readBuffer.texture,
      this.renderToScreen ? null : writeBuffer,
      readBuffer.width,
      readBuffer.height,
      null
    );
  }

  /**
   * Draws `input` (a finished picture of `width` × `height` pixels, in display colours) with
   * the player's settings into `output`. `viewport`: the part of the picture that the game
   * draws its scene to, in pixels; null for all of it. `insets`: where it drew something else
   * over that.
   */
  public draw(
    renderer: WebGLRenderer,
    input: Texture,
    output: WebGLRenderTarget | null,
    width: number,
    height: number,
    viewport: Vector4 | null,
    insets: ReadonlyArray<CanvasArea> = []
  ): void {
    if (width < 1 || height < 1) {
      return;
    }
    const previous = {
      target: renderer.getRenderTarget(),
      autoClear: renderer.autoClear,
      xr: renderer.xr.enabled,
      toneMapping: renderer.toneMapping,
      countsPerDraw: renderer.info.autoReset,
    };
    renderer.autoClear = false;
    renderer.xr.enabled = false;
    // The picture is tone mapped already.
    renderer.toneMapping = NoToneMapping;
    // The game's statistics (renderer.info) go on counting from its own draw.
    renderer.info.autoReset = false;
    const draw: ScreenDraw = (material, target) => {
      this.triangle.draw(renderer, material, target);
    };
    try {
      setUniform(this.composite, "tDiffuse", input);
      const defines: Record<string, string> = this.contrast ? { SA_CONTRAST: "" } : {};
      if (this.flash && this.canLimitFlashes(renderer)) {
        const limited = this.limiter.update(
          renderer,
          draw,
          input,
          width,
          height,
          now(),
          this.contrast
        );
        setUniform(this.composite, "tShown", limited.shown);
        setUniform(this.composite, "tShare", limited.share);
        setUniform(this.composite, "tWhole", limited.whole);
        defines.SA_FLASH = "";
      }
      if (this.outline) {
        const reach = this.drawOutlines(renderer, draw, width, height, viewport, insets);
        defines.SA_OUTLINE = "";
        defines.SA_REACH = String(reach);
      }
      setDefines(this.composite, defines);
      renderer.setRenderTarget(output);
      if (this.clear) {
        renderer.clear();
      }
      draw(this.composite, output);
    } finally {
      renderer.setRenderTarget(previous.target);
      renderer.autoClear = previous.autoClear;
      renderer.xr.enabled = previous.xr;
      renderer.toneMapping = previous.toneMapping;
      renderer.info.autoReset = previous.countsPerDraw;
    }
  }

  /** Frees the graphics memory. The pass can be used again: it then starts afresh. */
  public dispose(): void {
    this.triangle.dispose();
    this.composite.dispose();
    this.spread.dispose();
    this.limiter.dispose();
    this.mask.dispose();
    this.spreadTarget?.dispose();
    this.spreadTarget = null;
    this.nothingNear?.dispose();
    this.nothingNear = null;
    this.flashSupported = undefined;
  }

  /** False on the rare graphics cards that cannot hold the flash limiter's state. */
  private canLimitFlashes(renderer: WebGLRenderer): boolean {
    if (this.flashSupported === undefined) {
      this.flashSupported = FlashLimiter.isSupported(renderer);
      if (!this.flashSupported) {
        console.warn(
          "[SuperAble] Anti-flash is off: this graphics card cannot render to float textures."
        );
      }
    }
    return this.flashSupported;
  }

  /** Marks the insets, where what the game drew covers the tagged objects: no outlines there. */
  private clearInsets(
    renderer: WebGLRenderer,
    target: WebGLRenderTarget,
    insets: ReadonlyArray<CanvasArea>,
    scale: number
  ): void {
    const clearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clearColor);
    renderer.setClearColor(0x000000, 0);
    target.scissorTest = true;
    for (const { x, y, width, height } of insets) {
      target.scissor.set(x, y, width, height).multiplyScalar(scale).round();
      renderer.setRenderTarget(target);
      renderer.clear(true, false, false);
    }
    target.scissorTest = false;
    renderer.setClearColor(this.clearColor, clearAlpha);
  }

  /** Finds the tagged objects in the picture; returns how many pixels away a line can reach. */
  private drawOutlines(
    renderer: WebGLRenderer,
    draw: ScreenDraw,
    width: number,
    height: number,
    viewport: Vector4 | null,
    insets: ReadonlyArray<CanvasArea>
  ): number {
    // Insets are in the units of the game's own setSize(), often but not always CSS pixels.
    renderer.getSize(this.gameSize);
    const scale = this.gameSize.x > 0 ? width / this.gameSize.x : 1;
    // Widths are in CSS pixels, as the player sees the canvas; the picture may have more or fewer.
    const shownWidth = renderer.domElement.clientWidth;
    const lineScale = shownWidth > 0 ? width / shownWidth : scale;
    // Never thinner than the pixels of a game that draws a small picture and enlarges it.
    const line = Math.max(1, this.width * lineScale);
    const edge = Math.max(1, EDGE_WIDTH * lineScale);
    const reach = Math.min(MAX_REACH, Math.ceil(line + edge + 1));
    this.texel.set(1 / width, 1 / height);
    setUniform(this.composite, "uWidth", line);
    setUniform(this.composite, "uEdgeWidth", edge);

    const mask = this.mask.draw(renderer, width, height, viewport);
    if (!mask) {
      if (!this.nothingNear) {
        this.nothingNear = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
        this.nothingNear.needsUpdate = true;
      }
      setUniform(this.composite, "tSpread", this.nothingNear);
      return reach;
    }
    this.spreadTarget ??= new WebGLRenderTarget(width, height, {
      type: UnsignedByteType,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      depthBuffer: false,
    });
    if (this.spreadTarget.width !== width || this.spreadTarget.height !== height) {
      this.spreadTarget.setSize(width, height);
    }
    setDefines(this.spread, { SA_REACH: String(reach) });
    setUniform(this.spread, "tMask", mask.texture);
    draw(this.spread, this.spreadTarget);
    this.clearInsets(renderer, this.spreadTarget, insets, scale);
    setUniform(this.composite, "tSpread", this.spreadTarget.texture);
    return reach;
  }
}
