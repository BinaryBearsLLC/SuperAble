import { FramebufferTexture, LinearFilter, RGBAFormat, Vector2, Vector4 } from "three";
import type { Camera, Object3D, Scene, WebGLRenderer } from "three";
import type { ConfigStore } from "../core/store.js";
import { parseColor, toHex } from "./color.js";
import { ROLES } from "./mask.js";
import { SuperAblePass } from "./pass.js";
import type { OutlineStyle, VisualModule, VisualPass, VisualTagRole } from "./types.js";

/**
 * Outline colours unless the game picks its own: colours that stay apart for the common kinds of
 * colour blindness (three of the Okabe-Ito palette, and white), and differ in lightness too.
 */
const DEFAULT_STYLE: OutlineStyle = Object.freeze({
  colors: Object.freeze({
    enemy: "#d55e00",
    interactive: "#f0e442",
    goal: "#56b4e9",
    player: "#ffffff",
  }),
  width: 3,
});
/** What the game draws with now: it may come late, and change. */
interface GameView {
  readonly renderer: WebGLRenderer | null;
  readonly scene: Scene | null;
  readonly camera: Camera | null;
}
/** Thinner lines are easy to miss, thicker ones hide the game (CSS pixels). */
const MIN_WIDTH = 2;
const MAX_WIDTH = 8;
const TOP_LEFT = new Vector2(0, 0);

/**
 * The visual module: owns the post-processing pass, the tagged objects and the outline style,
 * and draws the game's frame through the pass for games without their own EffectComposer.
 */
export class Visual implements VisualModule {
  private readonly tags = new Map<Object3D, VisualTagRole>();
  private readonly pass: SuperAblePass;
  private readonly passes: ReadonlyArray<VisualPass>;
  private readonly unsubscribe: () => void;
  private readonly size = new Vector2();
  private style: OutlineStyle = DEFAULT_STYLE;
  /** A copy of the canvas, for `render()`. */
  private screen: FramebufferTexture | null = null;
  private readonly viewport = new Vector4();
  private readonly drawnTo = new Vector4();
  private disposed = false;
  private warnedAboutTarget = false;
  private warnedAboutView = false;
  private canCopy: boolean | undefined;

  constructor(
    private readonly store: ConfigStore,
    private readonly view: GameView
  ) {
    this.pass = new SuperAblePass({ view, tags: this.tags });
    this.passes = Object.freeze([this.pass]);
    this.sync();
    this.unsubscribe = store.subscribe(() => {
      this.sync();
    });
  }

  public tag(object: Object3D, role: VisualTagRole): void {
    if (!ROLES.includes(role)) {
      console.warn(`[SuperAble] Unknown role "${String(role)}": use ${ROLES.join(", ")}.`);
      return;
    }
    if (!(object as { isObject3D?: boolean } | null)?.isObject3D) {
      console.warn("[SuperAble] visual.tag() needs a Three.js object.");
      return;
    }
    if (this.disposed) {
      return;
    }
    this.tags.set(object, role);
    this.sync();
  }

  public untag(object: Object3D): void {
    if (this.tags.delete(object)) {
      this.sync();
    }
  }

  public getPasses(): ReadonlyArray<VisualPass> {
    return this.passes;
  }

  public shouldReduceMotion(): boolean {
    return this.store.get().visual.reduceMotion;
  }

  public getOutlineStyle(): OutlineStyle {
    return this.style;
  }

  public setOutlineStyle(style: {
    colors?: Partial<Record<VisualTagRole, string | number>> | undefined;
    width?: number | undefined;
  }): void {
    if (typeof style !== "object" || (style as unknown) === null) {
      console.warn("[SuperAble] setOutlineStyle() needs { colors, width }.");
      return;
    }
    const colors = { ...this.style.colors };
    for (const role of ROLES) {
      const wanted = style.colors?.[role];
      if (wanted === undefined) {
        continue;
      }
      const color = parseColor(wanted);
      if (color) {
        colors[role] = toHex(color);
      } else {
        console.warn(
          `[SuperAble] Outline colour for "${role}" ignored: use "#rrggbb" or 0xrrggbb.`
        );
      }
    }
    let width = this.style.width;
    if (typeof style.width === "number" && Number.isFinite(style.width)) {
      width = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, style.width));
    }
    if (
      width === this.style.width &&
      ROLES.every((role) => colors[role] === this.style.colors[role])
    ) {
      return;
    }
    this.style = Object.freeze({ colors: Object.freeze(colors), width });
    this.sync();
    // A legend on the game's settings screen follows.
    this.store.notify();
  }

  /**
   * Draws the game's scene, then applies the player's visual settings to the finished picture
   * on the canvas. With every visual setting off it is exactly `renderer.render(scene, camera)`.
   */
  public render(): void {
    const { renderer, scene, camera } = this.view;
    if (renderer && scene && camera) {
      renderer.render(scene, camera);
      this.applyToCanvas();
    } else if (!this.warnedAboutView) {
      this.warnedAboutView = true;
      console.warn(
        "[SuperAble] render() drew nothing: give SuperAble the renderer, scene and camera with attach()."
      );
    }
  }

  public applyToCanvas({ insets }: Parameters<VisualModule["applyToCanvas"]>[0] = {}): void {
    const { pass } = this;
    const { renderer } = this.view;
    if (!renderer || !pass.enabled || renderer.xr.isPresenting) {
      return;
    }
    if (renderer.getRenderTarget() !== null) {
      if (!this.warnedAboutTarget) {
        this.warnedAboutTarget = true;
        console.warn(
          "[SuperAble] The visual settings apply to the canvas: call renderer.setRenderTarget(null) " +
            "and draw the finished picture there first, or add visual.getPasses() to your EffectComposer."
        );
      }
      return;
    }
    renderer.getDrawingBufferSize(this.size);
    const { x: width, y: height } = this.size;
    if (width < 1 || height < 1) {
      return;
    }
    if (!this.canCopyCanvas(renderer)) {
      return;
    }
    const screen = this.copyScreen(renderer, width, height);
    // The picture is put back over the whole canvas, whatever part of it the game draws to.
    renderer.getViewport(this.viewport);
    renderer.getCurrentViewport(this.drawnTo);
    const scissor = renderer.getScissorTest();
    // From the pixels, not from the size in CSS pixels: with a fractional pixel ratio that one
    // can come out a pixel wider than the canvas, which would blur the picture. The quarter
    // makes both ways of rounding (down, or to the nearest) end on the right number.
    const ratio = renderer.getPixelRatio();
    renderer.setViewport(0, 0, (width + 0.25) / ratio, (height + 0.25) / ratio);
    renderer.setScissorTest(false);
    try {
      pass.draw(renderer, screen, null, width, height, this.drawnTo, insets);
    } finally {
      renderer.setViewport(this.viewport);
      renderer.setScissorTest(scissor);
    }
  }

  /** The game has a new renderer: starts afresh on it. */
  public forgetRenderer(): void {
    this.pass.dispose();
    this.screen?.dispose();
    this.screen = null;
    this.canCopy = undefined;
    this.sync();
  }

  /** Final: whatever is called later, the pass stays off and holds no graphics memory. */
  public dispose(): void {
    this.disposed = true;
    this.unsubscribe();
    this.tags.clear();
    this.pass.enabled = false;
    this.pass.dispose();
    this.screen?.dispose();
    this.screen = null;
  }

  private sync(): void {
    if (this.disposed) {
      return;
    }
    this.pass.update(this.store.get().visual, this.style);
  }

  /** False when the game created the WebGL context itself, without an alpha channel. */
  private canCopyCanvas(renderer: WebGLRenderer): boolean {
    if (this.canCopy === undefined) {
      this.canCopy = renderer.getContext().getContextAttributes()?.alpha !== false;
      if (!this.canCopy) {
        console.warn(
          "[SuperAble] The visual settings are off: the game's own WebGL context was created with " +
            "{ alpha: false }. Create it with alpha: true, or draw through an EffectComposer with " +
            "visual.getPasses()."
        );
      }
    }
    return this.canCopy;
  }

  /** A texture with what is on the canvas right now. */
  private copyScreen(renderer: WebGLRenderer, width: number, height: number): FramebufferTexture {
    if (!this.screen || this.screen.image.width !== width || this.screen.image.height !== height) {
      this.screen?.dispose();
      // The format is an argument in older Three.js versions only.
      const Texture = FramebufferTexture as unknown as new (
        width: number,
        height: number,
        format: number
      ) => FramebufferTexture;
      this.screen = new Texture(width, height, RGBAFormat);
      this.screen.minFilter = LinearFilter;
      this.screen.magFilter = LinearFilter;
    }
    // Older Three.js versions copy into whatever texture unit was used last: pick the first,
    // as newer versions do themselves.
    renderer.state.activeTexture(renderer.getContext().TEXTURE0);
    // Three.js r165 swapped the arguments: (position, texture) became (texture, position).
    const copier = renderer as unknown as {
      copyFramebufferToTexture: { (...args: unknown[]): void; readonly length: number };
    };
    if (copier.copyFramebufferToTexture.length >= 2) {
      copier.copyFramebufferToTexture(TOP_LEFT, this.screen);
    } else {
      copier.copyFramebufferToTexture(this.screen);
    }
    return this.screen;
  }
}
