/** One face landmark as the Face Landmarker gives it: x and y from 0 to 1 across the image. */
export interface FacePoint {
  readonly x: number;
  readonly y: number;
}

/** Head angles in radians, as the player feels them: positive is right, up, tilted right. */
export interface HeadPose {
  /** Turning the head, as when saying "no". */
  readonly yaw: number;
  /** Nodding, as when saying "yes". */
  readonly pitch: number;
  /** Tilting the head towards a shoulder. */
  readonly roll: number;
}

/** Face Landmarker indices: nose tip, top of the forehead, chin, and the two sides of the face. */
const NOSE = 1;
const FOREHEAD = 10;
const CHIN = 152;
const SIDE_A = 234;
const SIDE_B = 454;

const clamp = (value: number): number => Math.max(-1, Math.min(1, value));

/**
 * Estimates where the head points from five face landmarks. The camera image is not mirrored:
 * the player's right is on the left of the image. The nose tip sits in front of the line
 * between the sides of the face, so its offset from the middle of that line, measured along
 * the line, says how far the head is turned, and across it how far it is nodded; the line from
 * chin to forehead gives the tilt. The values are good enough to steer with, and the neutral
 * pose is calibrated per player, so no absolute accuracy is needed.
 *
 * `aspect` is the image's width divided by its height (landmarks are relative to each).
 */
export function estimateHeadPose(
  landmarks: ReadonlyArray<FacePoint | undefined>,
  aspect: number
): HeadPose | null {
  const nose = landmarks[NOSE];
  const forehead = landmarks[FOREHEAD];
  const chin = landmarks[CHIN];
  const a = landmarks[SIDE_A];
  const b = landmarks[SIDE_B];
  if (!nose || !forehead || !chin || !a || !b || !(aspect > 0)) {
    return null;
  }
  // Same unit on both axes (the image height).
  const x = (point: FacePoint): number => point.x * aspect;

  // From one side of the face to the other, pointing to the right of the image.
  let acrossX = x(b) - x(a);
  let acrossY = b.y - a.y;
  if (acrossX < 0) {
    acrossX = -acrossX;
    acrossY = -acrossY;
  }
  const width = Math.hypot(acrossX, acrossY);
  if (!(width > 0)) {
    return null;
  }
  acrossX /= width;
  acrossY /= width;

  // Nose tip, from the middle of the face.
  const offsetX = x(nose) - (x(a) + x(b)) / 2;
  const offsetY = nose.y - (a.y + b.y) / 2;
  const half = width / 2;
  const sideways = (offsetX * acrossX + offsetY * acrossY) / half;
  // "Up" on the face: across, turned a quarter turn towards the top of the image.
  const upwards = (offsetX * acrossY - offsetY * acrossX) / half;

  // From chin to forehead; image y grows downwards.
  const upX = x(forehead) - x(chin);
  const upY = forehead.y - chin.y;

  const pose = {
    // The nose towards the right of the image is the player turning left.
    yaw: -Math.atan(sideways),
    pitch: Math.asin(clamp(upwards)),
    // The top of the head towards the left of the image is the player tilting right.
    roll: Math.atan2(-upX, -upY),
  };
  return Number.isFinite(pose.yaw + pose.pitch + pose.roll) ? pose : null;
}
