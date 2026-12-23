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
  isOrthographicCamera?: boolean | undefined;
}
interface ObjectLike {
  matrixWorld?: { elements: ArrayLike<number> } | undefined;
  up?: Point | undefined;
}

/** World position of a Three.js object, as of the last frame drawn; null if it is not one. */
export function worldPosition(object: unknown): Point | null {
  const e = (object as ObjectLike | null)?.matrixWorld?.elements;
  return e && e.length >= 16 ? { x: e[12]!, y: e[13]!, z: e[14]! } : null;
}

/** Which way is up for a Three.js object (`Object3D.up`). */
export function upOf(object: unknown): Point | undefined {
  return (object as ObjectLike | null)?.up;
}

/** A direction or offset, as [x, y, z]. */
type Vector = readonly [number, number, number];

const Y_UP: Point = { x: 0, y: 1, z: 0 };

function dot(a: Vector, b: Vector): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vector, b: Vector): Vector {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** The same direction with length 1; "up the y axis" for what has no direction. */
function toUnit({ x, y, z }: Point): Vector {
  const length = Math.hypot(x, y, z);
  return length > 0 ? [x / length, y / length, z / length] : [0, 1, 0];
}

/**
 * Direction of a world-space point as the player sees it, or `null` when there is none: no view
 * matrix, or a point on the listener itself. Three.js refreshes `matrixWorldInverse` in
 * `renderer.render()`; before the first render it is the identity (camera at the origin looking
 * down -z).
 *
 * It is measured over the ground, turned like the camera, so that height does not count: an
 * enemy behind stays behind while the player looks at the floor. Without a `listener` the player
 * is the camera (first person). With one (the character of a third-person or top-down game), it
 * is measured from the character: "ahead" is up the screen, "right" is right on the screen,
 * however steeply the camera looks down. An orthographic camera that looks along the ground
 * shows a 2D game (or one seen from the side): there "ahead" is up the screen too. So it is with
 * a perspective camera when the sound and the character are at exactly the same depth.
 */
export function cueDirection(
  camera: unknown,
  position: Point,
  listener: Point | null = null,
  listenerUp: Point = Y_UP
): CueDirection | null {
  const view = camera as CameraLike | null;
  const e = view?.matrixWorldInverse?.elements;
  if (!e || e.length < 16) {
    return null;
  }
  // The axes of the screen in the world: the rows of the (column-major) view matrix.
  const right: Vector = [e[0]!, e[4]!, e[8]!];
  const top: Vector = [e[1]!, e[5]!, e[9]!];
  const forward: Vector = [-e[2]!, -e[6]!, -e[10]!];
  const { x, y, z } = position;
  // From the camera, the offset comes out of the whole view matrix; from a character, of its place.
  const offset: Vector = listener
    ? [x - listener.x, y - listener.y, z - listener.z]
    : fromCamera(right, top, forward, e, position);

  const cameraUp = toUnit(view?.up ?? Y_UP);
  const up = listener ? groundUp(cameraUp, toUnit(listenerUp), forward) : cameraUp;
  const tilt = dot(right, up);
  const inView = (): CueDirection | null => toDirection(dot(offset, right), dot(offset, forward));
  const pitch = Math.abs(dot(forward, up));
  if (
    (view?.isOrthographicCamera === true && pitch < 0.05) ||
    (listener && pitch < 0.5 && isInFlatGame(offset, forward, up, tilt))
  ) {
    // A 2D game, or one seen from the side: everything happens on the plane of the screen.
    return toDirection(dot(offset, right), dot(offset, top));
  }
  if (!listener && (Math.abs(tilt) > LEANING || dot(top, up) < -1e-6)) {
    // Banking or upside down (a plane, a spaceship): there is no ground, only the view.
    return inView();
  }
  // The camera's right, without what points up or down; ahead is at a right angle to both.
  const along: Vector = [right[0] - tilt * up[0], right[1] - tilt * up[1], right[2] - tilt * up[2]];
  const length = Math.hypot(...along);
  if (length < 0.1) {
    return inView();
  }
  return toDirection(dot(offset, along) / length, dot(offset, cross(up, along)) / length);
}

/** A camera that leans over to a side by more than this (the sine of the angle) is banking. */
const LEANING = 0.2;
/** The camera of a 2D game may turn by this (the cosine: 18°), as it follows or shakes. */
const SQUARE = 0.95;

/**
 * The sound is in the plane of a 2D game: exactly as deep in the world as the character, on the
 * axis that the camera looks along. Measured in the world, because the camera turns a little. In
 * a 3D game that is a coincidence (two things in one row of a grid), so it counts only when it
 * matters: at the character's own height, the ground gives left and right as well, unless the
 * camera rolls.
 */
function isInFlatGame(offset: Vector, forward: Vector, up: Vector, tilt: number): boolean {
  const size = forward.map(Math.abs);
  const most = Math.max(...size);
  const nothing = 1e-6 * Math.hypot(...offset);
  return (
    most > SQUARE &&
    Math.abs(offset[size.indexOf(most)]!) < nothing &&
    (Math.abs(dot(offset, up)) > nothing || Math.abs(tilt) > 0.05)
  );
}

function fromCamera(
  right: Vector,
  top: Vector,
  forward: Vector,
  e: ArrayLike<number>,
  { x, y, z }: Point
): Vector {
  const place: Vector = [x, y, z];
  const seen = [
    dot(place, right) + e[12]!,
    dot(place, top) + e[13]!,
    dot(place, forward) - e[14]!,
  ] as const;
  const back = (axis: 0 | 1 | 2): number =>
    seen[0] * right[axis] + seen[1] * top[axis] + seen[2] * forward[axis];
  return [back(0), back(1), back(2)];
}

/**
 * Which way is up in the world. The camera says it, except in a game seen from above whose
 * camera was told that north is up (`camera.up.set(0, 0, -1)`): there the character knows. With
 * +z it can also be a world where z is up: it is if the camera looks down along z. A level camera
 * there looks the same as one above a map, so such a game sets the up of its objects too.
 */
function groundUp(cameraUp: Vector, listenerUp: Vector, forward: Vector): Vector {
  const isOther = Math.abs(dot(cameraUp, listenerUp)) < 0.1;
  const looksDown = dot(forward, listenerUp) < -0.5;
  const isNorth = cameraUp[2] < 0.9 || dot(forward, cameraUp) > -0.05;
  return isOther && looksDown && isNorth ? listenerUp : cameraUp;
}

function toDirection(right: number, ahead: number): CueDirection | null {
  if (!Number.isFinite(right) || !Number.isFinite(ahead) || Math.hypot(right, ahead) < 1e-6) {
    return null;
  }
  const angle = Math.atan2(right, ahead);
  return { angle, word: wordFor(angle, null) };
}

/** Degrees that a sound goes past the border between two words before its word changes. */
const PAST_BORDER = 5;

/** The word for an angle; `last` is the one it had, so that it does not flicker at a border. */
export function wordFor(angle: number, last: CueDirectionWord | null): CueDirectionWord {
  const degrees = Math.abs((angle * 180) / Math.PI);
  const isSide = last === "left" || last === "right";
  /** How much wider the part of this word is, for a sound that is in it or beside it. */
  const extra = (word: CueDirectionWord): number =>
    last === word ? PAST_BORDER : isSide ? -PAST_BORDER : 0;
  if (degrees <= 30 + extra("ahead")) {
    return "ahead";
  }
  if (degrees >= 150 - extra("behind")) {
    return "behind";
  }
  return angle > 0 ? "right" : "left";
}
