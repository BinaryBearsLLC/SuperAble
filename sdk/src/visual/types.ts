import type { Object3D, WebGLRenderer, WebGLRenderTarget } from "three";

/**
 * What a tagged object is to the player; each role gets its own outline colour: `enemy` (also a
 * bullet or a trap: what harms), `interactive`, `goal`, and `player` (the player's own
 * character, in a game that shows it, and those on their side).
 */
export type VisualTagRole = "enemy" | "interactive" | "goal" | "player";

/** A part of the canvas in CSS pixels, from its bottom left corner, as `setViewport` takes it. */
export interface CanvasArea {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** How the outlines around tagged objects look: the colours and the width are the game's choice. */
export interface OutlineStyle {
  /** Line colour for each role, as "#rrggbb". */
  readonly colors: Readonly<Record<VisualTagRole, string>>;
  /** Line width in CSS pixels (2 to 8). */
  readonly width: number;
}

/**
 * SuperAble's post-processing pass. It has the shape of a Three.js `Pass`
 * (`three/addons/postprocessing/Pass.js`), so an `EffectComposer` takes it as it is.
 */
export interface VisualPass {
  readonly isPass: boolean;
  /** True while a visual setting is on; SuperAble keeps it up to date. */
  enabled: boolean;
  needsSwap: boolean;
  clear: boolean;
  renderToScreen: boolean;
  setSize(width: number, height: number): void;
  render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
    deltaTime?: number,
    maskActive?: boolean
  ): void;
  dispose(): void;
}

export interface VisualModule {
  /**
   * Marks an object (and everything inside it) with what it is to the player: with `config.visual.highContrastOutline` on, it gets an outline in the role's colour.
   * Tagging it again changes its role.
   */
  tag(object: Object3D, role: VisualTagRole): void;

  /** Removes the mark. Call it when the object leaves the game for good. */
  untag(object: Object3D): void;

  /**
   * Applies the player's visual settings to what is on the canvas now. For games that draw
   * their frame in their own way (an effects library, several scenes or cameras): call it last,
   * in the same frame, in place of `SuperAble.render()`. Does nothing while the settings are off.
   * `insets`: the areas where the game drew something else over its main view (a minimap, a rear
   * mirror): the outlines of what is behind them stay out.
   */
  applyToCanvas(options?: { insets?: ReadonlyArray<CanvasArea> | undefined }): void;

  /**
   * For games with their own Three.js `EffectComposer`: the passes to add to it, last, after
   * `OutputPass` (or after the gamma-correction pass of older set-ups). Always the same array.
   */
  getPasses(): ReadonlyArray<VisualPass>;

  /**
   * True when the player wants less motion (`config.visual.reduceMotion`, which follows their
   * system until they choose in the game): skip camera shake, screen bobbing and other large
   * moving effects.
   */
  shouldReduceMotion(): boolean;

  /** The outline colours and width in use (frozen; the same object until they change). */
  getOutlineStyle(): OutlineStyle;

  /** Changes outline colours ("#rrggbb" or 0xrrggbb) and/or width; what is left out stays. */
  setOutlineStyle(style: {
    colors?: Partial<Record<VisualTagRole, string | number>> | undefined;
    width?: number | undefined;
  }): void;
}
