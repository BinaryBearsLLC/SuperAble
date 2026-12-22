import {
  BackSide,
  Color,
  CustomBlending,
  DoubleSide,
  FrontSide,
  Material,
  MaxEquation,
  MeshBasicMaterial,
  NearestFilter,
  NoBlending,
  Object3D,
  OneFactor,
  UnsignedByteType,
  WebGLRenderTarget,
} from "three";
import type { Camera, Scene, Side, Vector4, WebGLRenderer } from "three";
import type { VisualTagRole } from "./types.js";

export const ROLES: ReadonlyArray<VisualTagRole> = ["enemy", "interactive", "goal", "player"];

/** What the pass needs to know about the game. */
export interface PassHost {
  /** The scene and camera in use now (the game may switch them). */
  readonly view: { readonly scene: Scene | null; readonly camera: Camera | null };
  /** The tagged objects with their roles. */
  readonly tags: ReadonlyMap<Object3D, VisualTagRole>;
}

type Drawable = Object3D & {
  material: Material | Material[];
  isMesh?: boolean;
  isLine?: boolean;
  isSprite?: boolean;
  isPoints?: boolean;
  isBatchedMesh?: boolean;
};

/** The part of a shader in the making (`onBeforeCompile`) that matters here. */
interface Shader {
  uniforms: Record<string, { value: unknown }>;
}

const MOST_MATERIALS = 200;

/** What is written there goes through a function of its class, which may keep it for good. */
function hasSetter(object: object, name: string): boolean {
  for (let at: object | null = object; at; at = Object.getPrototypeOf(at) as object | null) {
    const property = Object.getOwnPropertyDescriptor(at, name);
    if (property) {
      return !("value" in property);
    }
  }
  return false;
}

/** A value the game sets, and not one it works out each time it is read. */
function isPlain(uniform: { value: unknown }): boolean {
  return Object.getOwnPropertyDescriptor(uniform, "value")?.writable === true;
}

/** `old` and `current` are one value from now on: the game may have kept either to change it. */
function follow(old: { value: unknown }, current: { value: unknown }): void {
  if (old === current || !isPlain(old) || !isPlain(current)) {
    return;
  }
  current.value = old.value;
  Object.defineProperty(old, "value", {
    configurable: true,
    enumerable: true,
    get: () => current.value,
    set: (value: unknown) => {
      current.value = value;
    },
  });
}

/** The game never shows it: an invisible hitbox, for example. */
function isInvisible(material: Material): boolean {
  return !material.visible || (material.transparent && material.opacity === 0);
}

/** Glass, smoke, a cage, a backdrop, screen effects: the player sees what is behind. */
function isSeeThrough(material: Material): boolean {
  const { transmission } = material as { transmission?: number };
  return (
    isInvisible(material) ||
    material.transparent ||
    !material.depthWrite ||
    !material.depthTest ||
    (material as { wireframe?: boolean }).wireframe === true ||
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
    material.alphaHash ||
    Boolean(own.displacementMap) ||
    changesShader(material)
  );
}

/** Three.js's own shader with holes cut out: a fence, leaves, hair. */
function hasHoles(material: Material): boolean {
  const { displacementMap, isShaderMaterial } = material as {
    displacementMap?: unknown;
    isShaderMaterial?: boolean;
  };
  return (
    (material.alphaTest > 0 || material.alphaHash) &&
    !isSeeThrough(material) &&
    !isShaderMaterial &&
    !displacementMap &&
    !changesShader(material)
  );
}

/** The game (or a library) adds its own code to one of Three.js's materials. */
function changesShader(material: Material): boolean {
  return material.onBeforeCompile !== Material.prototype.onBeforeCompile;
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
 * Draws the tagged objects of the scene as flat shapes, one channel of the picture per role, hidden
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
  /** Materials of the game drawn as they are, for their shape. */
  private readonly shaped = new Set<Material>();
  /** In the place of what a list of materials leaves out. Never drawn, so it holds nothing. */
  private readonly nothing = new MeshBasicMaterial({ visible: false });
  private readonly tagged: Array<{
    object: Drawable;
    material: Material | Material[];
    role: VisualTagRole;
  }> = [];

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
    if (!scene || !camera) {
      return null;
    }
    const target = this.getTarget(width, height);
    if (this.flat.size > MOST_MATERIALS) {
      // A game that keeps making new cut-open objects leaves unused ones behind.
      this.clearFlat();
    }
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
      this.visit(scene, undefined, camera);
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
      for (const material of this.shaped) {
        this.borrow(material, renderer);
      }
      renderer.render(scene, camera);
      // What is tagged, in its role's colour.
      for (const object of this.solid) {
        object.layers.mask = 0;
      }
      for (const { object, material, role } of this.tagged) {
        object.layers.mask = camera.layers.mask;
        object.material = this.getFlat(material, role);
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
      this.shaped.clear();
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
    this.clearFlat();
  }

  private clearFlat(): void {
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
  private visit(object: Object3D, outerRole: VisualTagRole | undefined, camera: Camera): void {
    if (!object.visible) {
      return;
    }
    const role = this.host.tags.get(object) ?? outerRole;
    this.silence(object);
    if ((object as Partial<Drawable>).material !== undefined) {
      this.sort(object as Drawable, role, camera);
    }
    for (const child of object.children) {
      this.visit(child, role, camera);
    }
  }

  /**
   * Callbacks of the game (a mirror that draws its reflection, values set for each object) are
   * for its own draw, and expect its own materials. What they set then still holds.
   */
  private silence(object: Object3D): void {
    const own = object as unknown as Record<string, unknown>;
    for (const name of ["onBeforeRender", "onAfterRender"] as const) {
      const callback = own[name];
      // A BatchedMesh needs its own, from Three.js, to draw at all.
      const prototype: unknown = (object as Drawable).isBatchedMesh
        ? Object.getPrototypeOf(object)
        : Object3D.prototype;
      const neutral = (prototype as Record<string, unknown>)[name];
      if (callback === neutral) {
        continue;
      }
      this.replace(object, name, neutral);
    }
  }

  private sort(object: Drawable, role: VisualTagRole | undefined, camera: Camera): void {
    const { material, layers } = object;
    this.borrowed.push(object);
    this.materials.push(material);
    this.layers.push(layers.mask);
    const hasShape = Boolean(object.isMesh || object.isLine) && !some(material, isFatLine);
    const isShown = (one: Material): boolean => !isInvisible(one) && one.colorWrite;
    if (role !== undefined && hasShape && some(material, isShown)) {
      if (layers.test(camera.layers)) {
        this.tagged.push({ object, material, role });
      }
      if (some(material, hasHoles)) {
        // Its bars hide what is behind them, its holes do not.
        object.material = this.shape(material, hasHoles);
      } else {
        layers.mask = 0;
      }
      return;
    }
    if (object.isSprite || every(material, isSeeThrough)) {
      layers.mask = 0;
      return;
    }
    this.solid.push(object);
    if (hasShape && !some(material, shapesItself)) {
      object.material = this.getFlat(material, null);
      return;
    }
    object.material = this.shape(material, (one) => !isSeeThrough(one));
  }

  /** The game's own materials, of a list only those that are `wanted`, to draw their shape. */
  private shape(
    material: Material | Material[],
    wanted: (one: Material) => boolean
  ): Material | Material[] {
    if (Array.isArray(material)) {
      return material.map((one) =>
        wanted(one) ? (this.shape(one, wanted) as Material) : this.nothing
      );
    }
    // Changed only once everything is sorted: a tagged object may have the same material.
    this.shaped.add(material);
    return material;
  }

  /** A material of the game, for its shape only, until the end of this draw. */
  private borrow(material: Material, renderer: WebGLRenderer): void {
    this.replace(material, "colorWrite", false);
    if (!changesShader(material) || hasSetter(material, "onBeforeCompile")) {
      return;
    }
    // Drawing to a texture may take another build of the shader, for which Three.js asks the game
    // for its values anew: they would start over, in the game's own picture too.
    const compile = material.onBeforeCompile.bind(material) as (...args: unknown[]) => void;
    const key = material.customProgramCacheKey();
    this.replace(material, "customProgramCacheKey", () => key);
    this.replace(material, "onBeforeCompile", (shader: Shader, ...rest: unknown[]) => {
      const { uniforms: old } = renderer.properties.get(material) as Partial<Shader>;
      const given = { ...shader.uniforms };
      compile(shader, ...rest);
      for (const [name, uniform] of Object.entries(shader.uniforms)) {
        if (old?.[name] && uniform !== given[name]) {
          follow(old[name], uniform);
        }
      }
    });
  }

  /** Puts another function in the place of one of the game's, until the end of this draw. */
  private replace(object: object, name: string, value: unknown): void {
    const target = object as Record<string, unknown>;
    const own = Object.getOwnPropertyDescriptor(object, name);
    const old = target[name];
    const isKeptElsewhere = hasSetter(object, name);
    target[name] = value;
    this.undo.push(() => {
      if (isKeptElsewhere) {
        target[name] = old;
      } else if (own) {
        Object.defineProperty(object, name, own);
      } else {
        delete target[name];
      }
    });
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
    // Several objects can be seen in one place: through glass, or through the holes of a fence.
    const cut = role !== null && hasHoles(original);
    const seeThrough = isSeeThrough(original) || cut;
    const visible = role === null ? !seeThrough : !isInvisible(original);
    const { depthTest, polygonOffset, polygonOffsetFactor, polygonOffsetUnits } = original;
    const planes = original.clippingPlanes?.length ? original.clippingPlanes : null;
    // Clipping planes belong to one material of the game; the rest is shared by all.
    const key = [
      role ?? "depth",
      side,
      visible,
      seeThrough,
      depthTest,
      cut,
      planes && original.uuid,
      polygonOffset && `${polygonOffsetFactor}/${polygonOffsetUnits}`,
    ]
      .map(String)
      .join();
    let material = this.flat.get(key);
    if (!material) {
      material = createFlatMaterial(role, side);
      material.visible = visible;
      material.depthTest = depthTest;
      // A sign on a wall, in the same plane: without it, parts of the sign would be in the wall.
      material.polygonOffset = polygonOffset || cut;
      material.polygonOffsetFactor = polygonOffset ? polygonOffsetFactor : 0;
      material.polygonOffsetUnits = polygonOffset ? polygonOffsetUnits : 0;
      if (cut) {
        // Just in front of its own bars, which are there already, and of nothing else: no factor,
        // which at an angle would bring it through a thin wall.
        material.polygonOffsetUnits -= 4;
      }
      if (role !== null && seeThrough) {
        // What is tagged behind tagged glass is still seen, and keeps its line: both count.
        material.transparent = true;
        material.depthWrite = false;
        material.blending = CustomBlending;
        material.blendEquation = MaxEquation;
        material.blendSrc = OneFactor;
        material.blendDst = OneFactor;
      }
      this.flat.set(key, material);
    }
    material.clippingPlanes = planes;
    material.clipIntersection = original.clipIntersection;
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
    // The nearest object is the one that is seen.
    blending: NoBlending,
  });
  // Not the back and then the front of what is seen through: the colour is the same.
  material.forceSinglePass = true;
  const index = role === null ? -1 : ROLES.indexOf(role);
  const channels = [0, 1, 2, 3].map((channel) => (channel === index ? "1.0" : "0.0")).join(", ");
  // Three.js's own vertex shader (skinning, morphing, instancing), and a plain fragment shader.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      #include <clipping_planes_pars_fragment>
      void main() {
        #include <clipping_planes_fragment>
        #include <logdepthbuf_fragment>
        gl_FragColor = vec4(${channels});
      }`;
  };
  material.customProgramCacheKey = () => `superable-mask:${channels}`;
  return material;
}
