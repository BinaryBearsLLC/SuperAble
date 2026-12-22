import type { CueDirectionWord } from "./types.js";

/** Where a sound is relative to the player. */
export interface CueDirection {
  /** Radians: 0 ahead, +π/2 right, ±π behind, -π/2 left. */
  angle: number;
  word: CueDirectionWord;
}

export interface Point {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** The parts of Three.js objects this needs (kept structural: no runtime `three` import). */
interface CameraLike {
  matrixWorldInverse?: { elements: ArrayLike<number> } | undefined;
  up?: Point | undefined;
}
interface ObjectLike {
  matrixWorld?: { elements: ArrayLike<number> } | undefined;
}

/** World position of a Three.js object, as of the last frame drawn; null if it is not one. */
export function worldPosition(object: unknown): Point | null {
  const e = (object as ObjectLike | null)?.matrixWorld?.elements;
  return e && e.length >= 16 ? { x: e[12]!, y: e[13]!, z: e[14]! } : null;
}

/**
 * Direction of a world-space point as the player sees it, or `null` when there is none: no view
 * matrix, or a point on the listener itself. Three.js refreshes `matrixWorldInverse` in
 * `renderer.render()`; before the first render it is the identity (camera at the origin looking
 * down -z).
 *
 * Without a `listener` the player is the camera (first person): the direction is the one in its
 * view. With one (the character of a third-person or top-down game), it is measured from the
 * character over the ground, turned like the camera: "ahead" is up the screen, "right" is right
 * on the screen, however steeply the camera looks down.
 */
export function cueDirection(
  camera: unknown,
  position: Point,
  listener: Point | null = null
): CueDirection | null {
  const view = camera as CameraLike | null;
  const e = view?.matrixWorldInverse?.elements;
  if (!e || e.length < 16) {
    return null;
  }
  return (
    (listener && alongGround(e, view?.up, position, listener)) ?? inView(e, position, listener)
  );
}

function inView(e: ArrayLike<number>, { x, y, z }: Point, from: Point | null): CueDirection | null {
  // View space (column-major matrix): +x is right, -z is straight ahead.
  const toView = (point: Point, row: number): number =>
    e[row]! * point.x + e[row + 4]! * point.y + e[row + 8]! * point.z;
  const point = { x: x - (from?.x ?? 0), y: y - (from?.y ?? 0), z: z - (from?.z ?? 0) };
  const offset = from ? 0 : 1;
  return toDirection(toView(point, 0) + offset * e[12]!, -toView(point, 2) - offset * e[14]!);
}

function alongGround(
  e: ArrayLike<number>,
  cameraUp: Point | undefined,
  position: Point,
  from: Point
): CueDirection | null {
  const { x: ux, y: uy, z: uz } = cameraUp ?? { x: 0, y: 1, z: 0 };
  const up = Math.hypot(ux, uy, uz);
  // The camera's right, without what points up or down; ahead is at a right angle to both.
  const along = (e[0]! * ux + e[4]! * uy + e[8]! * uz) / (up * up);
  const [rx, ry, rz] = [e[0]! - along * ux, e[4]! - along * uy, e[8]! - along * uz];
  const right = Math.hypot(rx, ry, rz);
  if (!(up > 0) || !(right > 0.1)) {
    return null;
  }
  const [fx, fy, fz] = [uy * rz - uz * ry, uz * rx - ux * rz, ux * ry - uy * rx];
  const [dx, dy, dz] = [position.x - from.x, position.y - from.y, position.z - from.z];
  return toDirection(
    (dx * rx + dy * ry + dz * rz) / right,
    (dx * fx + dy * fy + dz * fz) / (right * up)
  );
}

function toDirection(right: number, ahead: number): CueDirection | null {
  if (!Number.isFinite(right) || !Number.isFinite(ahead) || Math.hypot(right, ahead) < 1e-6) {
    return null;
  }
  const angle = Math.atan2(right, ahead);
  const degrees = Math.abs((angle * 180) / Math.PI);
  const word = degrees <= 30 ? "ahead" : degrees >= 150 ? "behind" : angle > 0 ? "right" : "left";
  return { angle, word };
}
