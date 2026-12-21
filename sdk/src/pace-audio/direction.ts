import type { CueDirectionWord } from "./types.js";

/** Where a sound is relative to the player's view. */
export interface CueDirection {
  /** Radians around the view axis: 0 ahead, +π/2 right, ±π behind, -π/2 left. */
  angle: number;
  word: CueDirectionWord;
}

/** The part of a Three.js camera this needs (kept structural: no runtime `three` import). */
interface CameraLike {
  matrixWorldInverse?: { elements: ArrayLike<number> } | undefined;
}

/**
 * Direction of a world-space point as seen from the camera, or `null` when the object has no
 * view matrix or the point sits on the camera itself. Three.js refreshes `matrixWorldInverse`
 * in `renderer.render()`; before the first render it is the identity (camera at the origin
 * looking down -z).
 */
export function cueDirection(
  camera: unknown,
  position: { readonly x: number; readonly y: number; readonly z: number }
): CueDirection | null {
  const e = (camera as CameraLike | null)?.matrixWorldInverse?.elements;
  if (!e || e.length < 16) {
    return null;
  }
  // View space (column-major matrix): +x is right, -z is straight ahead.
  const x = e[0]! * position.x + e[4]! * position.y + e[8]! * position.z + e[12]!;
  const z = e[2]! * position.x + e[6]! * position.y + e[10]! * position.z + e[14]!;
  if (!Number.isFinite(x) || !Number.isFinite(z) || Math.hypot(x, z) < 1e-6) {
    return null;
  }
  const angle = Math.atan2(x, -z);
  const degrees = Math.abs((angle * 180) / Math.PI);
  const word = degrees <= 30 ? "ahead" : degrees >= 150 ? "behind" : angle > 0 ? "right" : "left";
  return { angle, word };
}
