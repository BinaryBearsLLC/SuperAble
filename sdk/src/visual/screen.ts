import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  NoBlending,
  OrthographicCamera,
  ShaderMaterial,
} from "three";
import type { WebGLRenderer, WebGLRenderTarget } from "three";
import { VERTEX_SHADER } from "./shaders.js";

/** Draws one full-screen shader into a target (null: the canvas). */
export type ScreenDraw = (material: ShaderMaterial, target: WebGLRenderTarget | null) => void;

/** A triangle that covers the whole picture, drawn with one shader after another. */
export class ScreenTriangle {
  private readonly geometry = new BufferGeometry();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly mesh: Mesh;

  constructor() {
    this.geometry.setAttribute(
      "position",
      new Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3)
    );
    this.geometry.setAttribute("uv", new Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2));
    this.mesh = new Mesh(this.geometry);
    this.mesh.frustumCulled = false;
  }

  public draw(
    renderer: WebGLRenderer,
    material: ShaderMaterial,
    target: WebGLRenderTarget | null
  ): void {
    this.mesh.material = material;
    renderer.setRenderTarget(target);
    renderer.render(this.mesh, this.camera);
  }

  public dispose(): void {
    this.geometry.dispose();
  }
}

export function createShader(
  fragmentShader: string,
  uniforms: Record<string, { value: unknown }>
): ShaderMaterial {
  const material = new ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader,
    uniforms,
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
  });
  // The numbers go out as they are.
  material.toneMapped = false;
  return material;
}

export function setUniform(material: ShaderMaterial, name: string, value: unknown): void {
  const uniform = material.uniforms[name];
  if (!uniform) {
    throw new Error(`[SuperAble] Missing uniform ${name}`);
  }
  uniform.value = value;
}

/** Chooses the parts of a shader to compile in; does nothing when they are the same as before. */
export function setDefines(material: ShaderMaterial, defines: Record<string, string>): void {
  if (JSON.stringify(material.defines) !== JSON.stringify(defines)) {
    material.defines = defines;
    material.needsUpdate = true;
  }
}
