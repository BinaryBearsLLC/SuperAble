import {
  BackSide,
  Color,
  DoubleSide,
  FrontSide,
  MeshBasicMaterial,
  NearestFilter,
  UnsignedByteType,
  WebGLRenderTarget,
} from "three";
import type { Camera, Material, Object3D, Scene, Side, Vector4, WebGLRenderer } from "three";
import type { VisualTagRole } from "./types.js";

export const ROLES: ReadonlyArray<VisualTagRole> = ["enemy", "interactive", "goal"];

/** What the pass needs to know about the game. */
export interface PassHost {
  /** The scene and camera in use now (the game may switch them). */
  readonly view: { readonly scene: Scene; readonly camera: Camera };
  /** The tagged objects with their roles. */
  readonly tags: ReadonlyMap<Object3D, VisualTagRole>;
}

type Drawable = Object3D & {
  material: Material | Material[];
  isMesh?: boolean;
  isLine?: boolean;
  isSprite?: boolean;
  isPoints?: boolean;
};

const ignoreDraw = (): void => undefined;

/** The game never shows it: an invisible hitbox, for example. */
function isInvisible(material: Material): boolean {
  return !material.visible || (material.transparent && material.opacity === 0);
}

/** Glass, smoke, screen effects: the player sees what is behind. */
function isSeeThrough(material: Material): boolean {
  const { transmission } = material as { transmission?: number };
  return (
    isInvisible(material) ||
    material.transparent ||
    !material.depthWrite ||
    (transmission !== undefined && transmission > 0)
  );
}

/** Its shape is made by the material itself (own shader, cut-out texture, displacement). */
function shapesItself(material: Material): boolean {
  const own = material as Material & {
    isShaderMaterial?: boolean;
    displacementMap?: unknown;
  };
  return (
    own.isShaderMaterial === true ||
    material.alphaTest > 0 ||
    Boolean(own.displacementMap) ||
    Object.prototype.hasOwnProperty.call(material, "onBeforeCompile")
  );
}

/** Fat lines (three/addons/lines) keep their real shape in their shader. */
function isFatLine(material: Material): boolean {
  return (material as { isLineMaterial?: boolean }).isLineMaterial === true;
}

function every(material: Material | Material[], test: (material: Material) => boolean): boolean {
  return Array.isArray(material) ? material.every(test) : test(material);
}

function some(material: Material | Material[], test: (material: Material) => boolean): boolean {
  return Array.isArray(material) ? material.some(test) : test(material);
}

/**
 * Draws the tagged objects of the scene as flat shapes, one colour channel per role, hidden
 * where something solid is in front of them. The game's objects are borrowed for two draws
 * (first what can hide, then what is tagged) and put back exactly as they were.
 */
export class TagMask {
  private target: WebGLRenderTarget | null = null;
  private readonly flat = new Map<string, MeshBasicMaterial>();
  private readonly clearColor = new Color();

  /** The objects borrowed for this frame, with their own material and layers. */
  private readonly borrowed: Drawable[] = [];
  private readonly materials: Array<Material | Material[]> = [];
  private readonly layers: number[] = [];
  /** Puts back the few other things that were changed. */
  private readonly undo: Array<() => void> = [];
  private readonly solid: Drawable[] = [];
  private readonly tagged: Array<{ object: Drawable; role: VisualTagRole }> = [];

  constructor(private readonly host: PassHost) {}

  /**
   * `viewport`: the part of the picture the game draws to, in pixels (null: all of it).
   * Returns null when no tagged object is on show.
   */
  public draw(
    renderer: WebGLRenderer,
    width: number,
    height: number,
    viewport: Vector4 | null
  ): WebGLRenderTarget | null {
    const { scene, camera } = this.host.view;
    const target = this.getTarget(width, height);
    if (viewport) {
      target.viewport.copy(viewport);
    } else {
      target.viewport.set(0, 0, width, height);
    }

    const { overrideMaterial, background, matrixWorldAutoUpdate } = scene;
    const shadows = renderer.shadowMap.autoUpdate;
    const clearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clearColor);
    try {
      this.visit(scene, undefined);
      if (this.tagged.length === 0) {
        return null;
      }
      scene.overrideMaterial = null;
      scene.background = null;
      // The game's own draw has just placed everything.
      scene.matrixWorldAutoUpdate = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();

      // What is solid, depth only: it hides the tagged objects behind it.
      renderer.render(scene, camera);
      // What is tagged, in its role's colour.
      for (const object of this.solid) {
        object.layers.mask = 0;
      }
      for (const { object, role } of this.tagged) {
        object.layers.mask = camera.layers.mask;
        object.material = this.getFlat(object.material, role);
      }
      renderer.render(scene, camera);
      return target;
    } finally {
      this.borrowed.forEach((object, index) => {
        object.material = this.materials[index]!;
        object.layers.mask = this.layers[index]!;
      });
      // Last change first, so that what was changed twice (a shared material) ends as it began.
      for (const undo of this.undo.reverse()) {
        undo();
      }
      this.borrowed.length = 0;
      this.materials.length = 0;
      this.layers.length = 0;
      this.undo.length = 0;
      this.solid.length = 0;
      this.tagged.length = 0;
      scene.overrideMaterial = overrideMaterial;
      scene.background = background;
      scene.matrixWorldAutoUpdate = matrixWorldAutoUpdate;
      renderer.shadowMap.autoUpdate = shadows;
      renderer.setClearColor(this.clearColor, clearAlpha);
    }
  }

  public dispose(): void {
    this.target?.dispose();
    this.target = null;
    for (const material of this.flat.values()) {
      material.dispose();
    }
    this.flat.clear();
  }

  private getTarget(width: number, height: number): WebGLRenderTarget {
    this.target ??= new WebGLRenderTarget(width, height, {
      type: UnsignedByteType,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      depthBuffer: true,
      // Only with a stencil buffer do older Three.js versions give 24 bits of depth.
      stencilBuffer: true,
    });
    if (this.target.width !== width || this.target.height !== height) {
      this.target.setSize(width, height);
    }
    return this.target;
  }

  /** Sorts what is on show into solid, tagged and left out; an inner tag wins over an outer one. */
  private visit(object: Object3D, outerRole: VisualTagRole | undefined): void {
    if (!object.visible) {
      return;
    }
    const role = this.host.tags.get(object) ?? outerRole;
    // Callbacks of the game (reflections drawn on the side, for example) are for its own draws.
    const own = object as { onBeforeRender?: unknown; onAfterRender?: unknown };
    let keepsCallbacks = false;
    if ((object as Partial<Drawable>).material !== undefined) {
      keepsCallbacks = this.sort(object as Drawable, role);
    }
    if (!keepsCallbacks) {
      for (const name of ["onBeforeRender", "onAfterRender"] as const) {
        if (Object.prototype.hasOwnProperty.call(object, name)) {
          const callback = own[name];
          own[name] = ignoreDraw;
          this.undo.push(() => {
            own[name] = callback;
          });
        }
      }
    }
    for (const child of object.children) {
      this.visit(child, role);
    }
  }

  /** True when the object is drawn with its own material, and so needs its callbacks. */
  private sort(object: Drawable, role: VisualTagRole | undefined): boolean {
    const { material, layers } = object;
    this.borrowed.push(object);
    this.materials.push(material);
    this.layers.push(layers.mask);
    const hasShape = Boolean(object.isMesh || object.isLine) && !some(material, isFatLine);
    const isShown = (one: Material): boolean => !isInvisible(one) && one.colorWrite;
    if (role !== undefined && hasShape && some(material, isShown)) {
      if (layers.test(this.host.view.camera.layers)) {
        this.tagged.push({ object, role });
      }
      layers.mask = 0;
      return false;
    }
    if (object.isSprite || every(material, isSeeThrough)) {
      layers.mask = 0;
      return false;
    }
    this.solid.push(object);
    if (hasShape && !some(material, shapesItself)) {
      object.material = this.getFlat(material, null);
      return false;
    }
    for (const one of Array.isArray(material) ? material : [material]) {
      const { colorWrite } = one;
      one.colorWrite = false;
      this.undo.push(() => {
        one.colorWrite = colorWrite;
      });
    }
    return true;
  }

  private getFlat(original: Material, role: VisualTagRole | null): Material;
  private getFlat(
    original: Material | Material[],
    role: VisualTagRole | null
  ): Material | Material[];
  private getFlat(
    original: Material | Material[],
    role: VisualTagRole | null
  ): Material | Material[] {
    if (Array.isArray(original)) {
      return original.map((material) => this.getFlat(material, role));
    }
    const side: Side =
      original.side === DoubleSide || original.side === BackSide ? original.side : FrontSide;
    const visible = role === null ? !isSeeThrough(original) : !isInvisible(original);
    const key = `${role ?? "depth"}:${side}:${visible}`;
    let material = this.flat.get(key);
    if (!material) {
      material = createFlatMaterial(role, side);
      material.visible = visible;
      this.flat.set(key, material);
    }
    return material;
  }
}

/** One plain colour whatever the object's own colours are, or depth only without a role. */
function createFlatMaterial(role: VisualTagRole | null, side: Side): MeshBasicMaterial {
  const material = new MeshBasicMaterial({
    side,
    fog: false,
    toneMapped: false,
    colorWrite: role !== null,
  });
  const index = role === null ? -1 : ROLES.indexOf(role);
  const channels = [0, 1, 2].map((channel) => (channel === index ? "1.0" : "0.0")).join(", ");
  // Three.js's own vertex shader (skinning, morphing, instancing), and a plain fragment shader.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      #include <clipping_planes_pars_fragment>
      void main() {
        #include <clipping_planes_fragment>
        #include <logdepthbuf_fragment>
        gl_FragColor = vec4(${channels}, 1.0);
      }`;
  };
  material.customProgramCacheKey = () => `superable-mask:${channels}`;
  return material;
}
