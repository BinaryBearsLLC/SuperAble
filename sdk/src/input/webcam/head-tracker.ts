import { DEFAULT_MODEL_URL, DEFAULT_WASM_URL, loadFaceLandmarker } from "./loader.js";
import type { FaceLandmarkerLike } from "./loader.js";
import { estimateHeadPose } from "./pose.js";
import type { HeadPose } from "./pose.js";
import type { HeadTrackingOptions, HeadTrackingState, HeadTrackingStatus } from "../types.js";

/** How far the head goes for a full push, from the neutral pose (radians). */
const RANGE: Readonly<HeadPose> = {
  yaw: (25 * Math.PI) / 180,
  pitch: (18 * Math.PI) / 180,
  roll: (22 * Math.PI) / 180,
};
/** The face is looked for this often at most: enough to steer, light on the game (ms). */
const DETECT_EVERY_MS = 45;
/** Smooths the jitter of the landmarks: time for most of a change to come through (ms). */
const SMOOTH_MS = 90;
/** Without a fresh reading for this long, the head counts as back to neutral (ms). */
const STALE_MS = 500;
/**
 * A face that just came into view steers nothing for this long (ms): the player is still
 * sitting down, and the first readings of a new face are the least reliable.
 */
const SETTLE_MS = 400;

const ZERO: Readonly<HeadPose> = Object.freeze({ yaw: 0, pitch: 0, roll: 0 });
const HEAD_CODES = ["HeadYaw", "HeadPitch", "HeadRoll"] as const;

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

export function isHeadCode(code: string): boolean {
  return /^Head(Yaw|Pitch|Roll)[+-]$/.test(code);
}

/** A name to show for a head movement used as an input, or null for other codes. */
export function describeHeadCode(code: string): string | null {
  switch (code) {
    case "HeadYaw+":
      return "Turn head right";
    case "HeadYaw-":
      return "Turn head left";
    case "HeadPitch+":
      return "Raise head";
    case "HeadPitch-":
      return "Lower head";
    case "HeadRoll+":
      return "Tilt head right";
    case "HeadRoll-":
      return "Tilt head left";
    default:
      return null;
  }
}

/**
 * Webcam head-tracking: turns head movements into inputs (`HeadYaw+`, `HeadPitch-`...) that
 * actions can be bound to, like keys and gamepad sticks. Nothing runs, and nothing is
 * downloaded, until `start()`: it asks for the camera first and loads MediaPipe only once the
 * camera is granted. The video never leaves the player's device.
 */
export class HeadTracker {
  private status: HeadTrackingStatus = "off";
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private landmarker: FaceLandmarkerLike | null = null;
  /** Changes on every start and stop, so a slow start that was cancelled knows it. */
  private run = 0;
  private frame: number | null = null;
  private detectedAt = 0;
  private videoTime = -1;
  /** The latest head angles, smoothed, before calibration. */
  private raw: HeadPose | null = null;
  private neutral: HeadPose | null = null;
  private seenAt = Number.NEGATIVE_INFINITY;
  /** When the face in view starts to steer (see SETTLE_MS). */
  private settledAt = Number.POSITIVE_INFINITY;
  /** Whether a face was in view at the last frame, to tell the game when that changes. */
  private visible = false;
  private state: HeadTrackingState | null = null;

  constructor(
    private readonly options: HeadTrackingOptions,
    private readonly onChange: () => void
  ) {}

  public start(): void {
    if (this.status !== "off") {
      return;
    }
    const run = ++this.run;
    this.setStatus("starting");
    void this.open(run).catch(() => {
      if (run === this.run) {
        this.release();
        this.setStatus("error");
      }
    });
  }

  public stop(): void {
    this.run += 1;
    this.release();
    this.setStatus("off");
  }

  /** Stops for good, without telling anyone. */
  public dispose(): void {
    this.run += 1;
    this.release();
    this.status = "off";
  }

  /** The pose the player holds now becomes "looking straight ahead". */
  public calibrate(): void {
    if (this.raw) {
      this.neutral = this.raw;
      this.settledAt = Math.min(this.settledAt, now());
      this.state = null;
    }
  }

  public getState(): HeadTrackingState {
    const pose = this.getPose();
    const previous = this.state;
    if (
      previous &&
      previous.status === this.status &&
      previous.stream === this.stream &&
      previous.faceVisible === (pose !== null) &&
      previous.yaw === (pose?.yaw ?? 0) &&
      previous.pitch === (pose?.pitch ?? 0) &&
      previous.roll === (pose?.roll ?? 0)
    ) {
      return previous;
    }
    this.state = Object.freeze({
      status: this.status,
      faceVisible: pose !== null,
      yaw: pose?.yaw ?? 0,
      pitch: pose?.pitch ?? 0,
      roll: pose?.roll ?? 0,
      stream: this.stream,
    });
    return this.state;
  }

  /**
   * How far each head input is pushed, from 0 to 1, with the player's dead zone taken out:
   * `HeadYaw+`, `HeadYaw-`, `HeadPitch+`... All zero while there is no face to follow.
   */
  public read(deadzone: number): ReadonlyMap<string, number> {
    const values = new Map<string, number>();
    const pose = this.getPose() ?? ZERO;
    const amounts = [pose.yaw, pose.pitch, pose.roll];
    HEAD_CODES.forEach((name, index) => {
      const amount = amounts[index] ?? 0;
      const pushed =
        Math.abs(amount) <= deadzone ? 0 : (Math.abs(amount) - deadzone) / (1 - deadzone);
      values.set(`${name}+`, amount > 0 ? pushed : 0);
      values.set(`${name}-`, amount < 0 ? pushed : 0);
    });
    return values;
  }

  /**
   * Head angles from the neutral pose, as a share of the full range (-1 to 1); null while no
   * face is in view.
   */
  private getPose(): HeadPose | null {
    const { raw, neutral } = this;
    const time = now();
    if (this.status !== "on" || !raw || time - this.seenAt > STALE_MS) {
      return null;
    }
    if (!neutral || time < this.settledAt) {
      return ZERO;
    }
    const share = (axis: keyof HeadPose): number =>
      Math.max(-1, Math.min(1, (raw[axis] - neutral[axis]) / RANGE[axis]));
    return { yaw: share("yaw"), pitch: share("pitch"), roll: share("roll") };
  }

  private setStatus(status: HeadTrackingStatus): void {
    if (status !== this.status) {
      this.status = status;
      this.state = null;
      this.onChange();
    }
  }

  private async open(run: number): Promise<void> {
    const media = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    if (!media || typeof media.getUserMedia !== "function") {
      // No camera access on this page (e.g. not served over HTTPS).
      this.setStatus("no-camera");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await media.getUserMedia({
        audio: false,
        // A small image is enough to find a face, and quick to process.
        video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: "user" },
      });
    } catch (error) {
      if (run === this.run) {
        const name = error instanceof Error ? error.name : "";
        const denied = name === "NotAllowedError" || name === "SecurityError";
        this.setStatus(denied ? "denied" : "no-camera");
      }
      return;
    }
    if (run !== this.run) {
      stopStream(stream);
      return;
    }
    this.stream = stream;
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    this.video = video;
    // The camera is granted: only now is MediaPipe downloaded.
    const [landmarker] = await Promise.all([
      loadFaceLandmarker(
        this.options.wasmUrl ?? DEFAULT_WASM_URL,
        this.options.modelUrl ?? DEFAULT_MODEL_URL
      ),
      video.play(),
    ]);
    if (run !== this.run) {
      landmarker.close();
      return;
    }
    this.landmarker = landmarker;
    this.setStatus("on");
    this.frame = requestAnimationFrame(this.onFrame);
  }

  private release(): void {
    if (this.frame !== null) {
      cancelAnimationFrame(this.frame);
      this.frame = null;
    }
    this.landmarker?.close();
    this.landmarker = null;
    if (this.video) {
      this.video.srcObject = null;
      this.video = null;
    }
    if (this.stream) {
      stopStream(this.stream);
      this.stream = null;
    }
    this.raw = null;
    this.neutral = null;
    this.videoTime = -1;
    this.seenAt = Number.NEGATIVE_INFINITY;
    this.settledAt = Number.POSITIVE_INFINITY;
    this.visible = false;
    this.state = null;
  }

  private readonly onFrame = (): void => {
    const { video, landmarker } = this;
    if (!video || !landmarker) {
      return;
    }
    this.frame = requestAnimationFrame(this.onFrame);
    this.detect(video, landmarker);
    // The game's screens hear when the face goes out of view or comes back.
    const visible = this.getPose() !== null;
    if (visible !== this.visible) {
      this.visible = visible;
      this.onChange();
    }
  };

  private detect(video: HTMLVideoElement, landmarker: FaceLandmarkerLike): void {
    const time = now();
    const ready = video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0;
    if (
      !ready ||
      time - this.detectedAt < DETECT_EVERY_MS ||
      video.currentTime === this.videoTime
    ) {
      return;
    }
    const elapsed = time - this.detectedAt;
    this.detectedAt = time;
    this.videoTime = video.currentTime;
    let pose: HeadPose | null = null;
    try {
      const face = landmarker.detectForVideo(video, time).faceLandmarks?.[0];
      pose = face ? estimateHeadPose(face, video.videoWidth / video.videoHeight) : null;
    } catch {
      pose = null;
    }
    if (!pose) {
      return;
    }
    const fresh = this.raw === null || time - this.seenAt > STALE_MS;
    this.seenAt = time;
    if (fresh || !this.raw) {
      this.raw = pose;
      this.settledAt = time + SETTLE_MS;
    } else {
      const keep = Math.exp(-elapsed / SMOOTH_MS);
      const previous = this.raw;
      const blend = (axis: keyof HeadPose): number =>
        pose[axis] + (previous[axis] - pose[axis]) * keep;
      this.raw = { yaw: blend("yaw"), pitch: blend("pitch"), roll: blend("roll") };
    }
    // The pose the player first settles in is the neutral one, so tracking works before any
    // calibration.
    if (!this.neutral && time >= this.settledAt) {
      this.neutral = this.raw;
    }
  }
}

function stopStream(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    track.stop();
  }
}
