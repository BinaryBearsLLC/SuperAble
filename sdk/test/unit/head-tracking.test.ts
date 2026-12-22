import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Camera, Scene, WebGLRenderer } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dependencies } from "../../package.json";
import { SuperAble } from "../../src/index.js";
import type { SuperAbleOptions } from "../../src/index.js";
import {
  DEFAULT_MODEL_URL,
  DEFAULT_WASM_URL,
  MEDIAPIPE_VERSION,
} from "../../src/input/webcam/loader.js";
import { estimateHeadPose } from "../../src/input/webcam/pose.js";
import type { FacePoint } from "../../src/input/webcam/pose.js";

/** Milestone 3C: webcam head-tracking, with MediaPipe and the camera replaced by fakes. */

const mediapipe = vi.hoisted(() => {
  const landmarker = {
    detectForVideo: vi.fn((): { faceLandmarks: unknown[] } => ({ faceLandmarks: [] })),
    close: vi.fn(),
  };
  return {
    landmarker,
    forVisionTasks: vi.fn((url: string) => Promise.resolve({ url })),
    createFromOptions: vi.fn<(fileset: unknown, options: unknown) => Promise<typeof landmarker>>(
      () => Promise.resolve(landmarker)
    ),
  };
});

vi.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: { forVisionTasks: mediapipe.forVisionTasks },
  FaceLandmarker: { createFromOptions: mediapipe.createFromOptions },
}));

const DEGREES = Math.PI / 180;

/**
 * The five landmarks of a simple head, seen by a camera in front of it. Head space: x is the
 * player's right, y is up, z points at the camera. The image is not mirrored, so the player's
 * right lands on the left of the image. Angles in radians: right, up and tilted right are
 * positive.
 */
function face(yaw = 0, pitch = 0, roll = 0, aspect = 4 / 3, swapSides = false): FacePoint[] {
  const project = ([x0, y0, z0]: [number, number, number]): FacePoint => {
    // Tilt (top of the head to the player's right), then nod (nose up), then turn (nose right).
    const x1 = x0 * Math.cos(roll) + y0 * Math.sin(roll);
    const y1 = -x0 * Math.sin(roll) + y0 * Math.cos(roll);
    const y2 = y1 * Math.cos(pitch) + z0 * Math.sin(pitch);
    const z2 = -y1 * Math.sin(pitch) + z0 * Math.cos(pitch);
    const x3 = x1 * Math.cos(yaw) + z2 * Math.sin(yaw);
    const scale = 0.15;
    return { x: 0.5 - (x3 * scale) / aspect, y: 0.5 - y2 * scale };
  };
  const points: FacePoint[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  points[1] = project([0, -0.15, 1]);
  points[10] = project([0, 1.1, 0.5]);
  points[152] = project([0, -1.3, 0.45]);
  points[swapSides ? 454 : 234] = project([1, 0, 0]);
  points[swapSides ? 234 : 454] = project([-1, 0, 0]);
  return points;
}

describe("head pose from face landmarks", () => {
  it("is straight for a face looking at the camera", () => {
    const pose = estimateHeadPose(face(), 4 / 3);

    expect(pose?.yaw).toBeCloseTo(0, 5);
    expect(pose?.roll).toBeCloseTo(0, 5);
  });

  it("measures turning: right is positive", () => {
    expect(estimateHeadPose(face(20 * DEGREES), 4 / 3)?.yaw).toBeCloseTo(20 * DEGREES, 5);
    expect(estimateHeadPose(face(-20 * DEGREES), 4 / 3)?.yaw).toBeCloseTo(-20 * DEGREES, 5);
  });

  it("measures nodding: up is positive, and more is more", () => {
    const pitch = (angle: number): number => estimateHeadPose(face(0, angle), 4 / 3)?.pitch ?? NaN;

    expect(pitch(15 * DEGREES) - pitch(0)).toBeGreaterThan(10 * DEGREES);
    expect(pitch(-15 * DEGREES) - pitch(0)).toBeLessThan(-10 * DEGREES);
    expect(pitch(25 * DEGREES)).toBeGreaterThan(pitch(15 * DEGREES));
  });

  it("measures tilting: towards the right shoulder is positive", () => {
    expect(estimateHeadPose(face(0, 0, 15 * DEGREES), 4 / 3)?.roll).toBeCloseTo(15 * DEGREES, 5);
    expect(estimateHeadPose(face(0, 0, -15 * DEGREES), 4 / 3)?.roll).toBeCloseTo(-15 * DEGREES, 5);
  });

  it("keeps turning apart from tilting, whatever the image shape", () => {
    const wide = estimateHeadPose(face(20 * DEGREES, 0, 12 * DEGREES, 16 / 9), 16 / 9);

    // Tilted and turned at once, the two bleed into each other a little.
    expect(wide?.yaw).toBeCloseTo(20 * DEGREES, 1);
    expect(wide?.roll).toBeGreaterThan(8 * DEGREES);
    expect(wide?.roll).toBeLessThan(16 * DEGREES);
  });

  it("does not depend on which side landmark is which", () => {
    const pose = estimateHeadPose(face(20 * DEGREES, 0, 0, 4 / 3, true), 4 / 3);

    expect(pose?.yaw).toBeCloseTo(20 * DEGREES, 5);
  });

  it("gives up on incomplete or broken landmarks", () => {
    expect(estimateHeadPose([], 4 / 3)).toBeNull();
    expect(estimateHeadPose(face().slice(0, 300), 4 / 3)).toBeNull();
    expect(estimateHeadPose(face(), 0)).toBeNull();
    const collapsed = face();
    collapsed[454] = collapsed[234]!;
    expect(estimateHeadPose(collapsed, 4 / 3)).toBeNull();
  });
});

describe("MediaPipe version", () => {
  it("the CDN files match the installed library and the pinned dependency", () => {
    const require = createRequire(import.meta.url);
    const entry = require.resolve("@mediapipe/tasks-vision");
    const installed = JSON.parse(
      readFileSync(new URL("package.json", `file://${entry}`), "utf8")
    ) as { version: string };

    expect(installed.version).toBe(MEDIAPIPE_VERSION);
    expect(dependencies["@mediapipe/tasks-vision"]).toBe(MEDIAPIPE_VERSION);
    expect(DEFAULT_WASM_URL).toContain(`@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`);
  });
});

describe("webcam head-tracking", () => {
  let sdk: SuperAble | undefined;
  let getUserMedia: ReturnType<typeof vi.fn>;
  let track: { stop: ReturnType<typeof vi.fn> };
  let stream: MediaStream;
  /** What the fake camera sees; null is an empty room. */
  let seen: FacePoint[] | null;

  function createSdk(options: Partial<SuperAbleOptions> = {}): SuperAble {
    sdk = new SuperAble({
      renderer: {} as WebGLRenderer,
      scene: {} as Scene,
      camera: {} as Camera,
      ...options,
    });
    sdk.input.defineActions({
      lookRight: {
        label: "Look right",
        defaultKeys: ["ArrowRight", "HeadYaw+"],
        axis: { name: "look", value: 1 },
      },
      lookLeft: {
        label: "Look left",
        defaultKeys: ["ArrowLeft", "HeadYaw-"],
        axis: { name: "look", value: -1 },
      },
      jump: { label: "Jump", defaultKeys: ["Space"] },
    });
    return sdk;
  }

  const turnOn = (a11y: SuperAble): void => {
    a11y.updateConfig({ input: { webcamHeadTrackingEnabled: true } });
  };

  /** Lets promises settle and frames run. */
  const wait = (ms = 0): Promise<void> => vi.advanceTimersByTimeAsync(ms).then(() => undefined);

  async function started(options: Partial<SuperAbleOptions> = {}): Promise<SuperAble> {
    const a11y = createSdk(options);
    turnOn(a11y);
    await wait(100);
    expect(a11y.input.getHeadTracking().status).toBe("on");
    // The face in view gets a moment before it steers.
    await wait(600);
    return a11y;
  }

  function cameraError(name: string): Error {
    const error = new Error(name);
    error.name = name;
    return error;
  }

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    seen = face();
    mediapipe.landmarker.detectForVideo.mockImplementation(() => ({
      faceLandmarks: seen ? [seen] : [],
    }));
    mediapipe.landmarker.close.mockClear();
    mediapipe.forVisionTasks.mockClear();
    mediapipe.createFromOptions.mockReset();
    mediapipe.createFromOptions.mockImplementation(() => Promise.resolve(mediapipe.landmarker));
    track = { stop: vi.fn() };
    stream = { getTracks: () => [track] } as unknown as MediaStream;
    getUserMedia = vi.fn(() => Promise.resolve(stream));
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia },
    });
    // A video element that behaves like a playing camera (happy-dom plays nothing).
    const createElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      const element = createElement(tag);
      if (tag === "video") {
        Object.defineProperties(element, {
          readyState: { value: 4 },
          videoWidth: { value: 320 },
          videoHeight: { value: 240 },
          currentTime: { get: () => performance.now() / 1000 },
          srcObject: { value: null, writable: true },
          play: { value: () => Promise.resolve() },
        });
      }
      return element;
    });
  });

  afterEach(() => {
    sdk?.dispose();
    sdk = undefined;
    Reflect.deleteProperty(navigator, "mediaDevices");
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("asks for nothing and loads nothing while it is off", async () => {
    const a11y = createSdk();
    await wait(100);

    expect(a11y.input.getHeadTracking()).toEqual({
      status: "off",
      faceVisible: false,
      yaw: 0,
      pitch: 0,
      roll: 0,
      stream: null,
    });
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(mediapipe.forVisionTasks).not.toHaveBeenCalled();
  });

  it("asks for the camera, then loads the face tracker", async () => {
    const a11y = createSdk();
    const changes = vi.fn();
    a11y.subscribe(changes);

    turnOn(a11y);
    expect(a11y.input.getHeadTracking().status).toBe("starting");
    await wait(100);

    const tracking = a11y.input.getHeadTracking();
    expect(tracking.status).toBe("on");
    expect(tracking.stream).toBe(stream);
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(mediapipe.forVisionTasks).toHaveBeenCalledWith(DEFAULT_WASM_URL);
    expect(mediapipe.createFromOptions.mock.calls[0]?.[1]).toMatchObject({
      baseOptions: { modelAssetPath: DEFAULT_MODEL_URL },
      runningMode: "VIDEO",
      numFaces: 1,
    });
    // The game's screens hear about each step: setting on, starting, running.
    expect(changes.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it("loads its files from the game's own server when told to", async () => {
    await started({
      headTracking: { wasmUrl: "/vendor/mediapipe", modelUrl: "/vendor/face_landmarker.task" },
    });

    expect(mediapipe.forVisionTasks).toHaveBeenCalledWith("/vendor/mediapipe");
    expect(mediapipe.createFromOptions.mock.calls[0]?.[1]).toMatchObject({
      baseOptions: { modelAssetPath: "/vendor/face_landmarker.task" },
    });
  });

  it("a refused camera loads nothing", async () => {
    getUserMedia.mockRejectedValue(cameraError("NotAllowedError"));
    const a11y = createSdk();

    turnOn(a11y);
    await wait(100);

    expect(a11y.input.getHeadTracking().status).toBe("denied");
    expect(mediapipe.forVisionTasks).not.toHaveBeenCalled();
  });

  it("reports a missing camera, and a page that may not use one", async () => {
    getUserMedia.mockRejectedValue(cameraError("NotFoundError"));
    const a11y = createSdk();
    turnOn(a11y);
    await wait(100);
    expect(a11y.input.getHeadTracking().status).toBe("no-camera");

    // Turning it off and on tries again.
    Reflect.deleteProperty(navigator, "mediaDevices");
    a11y.updateConfig({ input: { webcamHeadTrackingEnabled: false } });
    expect(a11y.input.getHeadTracking().status).toBe("off");
    turnOn(a11y);
    await wait(100);
    expect(a11y.input.getHeadTracking().status).toBe("no-camera");
  });

  it("falls back to the processor when the graphics card cannot run the tracker", async () => {
    mediapipe.createFromOptions.mockRejectedValueOnce(new Error("no WebGL"));

    await started();

    const delegates = mediapipe.createFromOptions.mock.calls.map(
      ([, options]) => (options as { baseOptions: { delegate: string } }).baseOptions.delegate
    );
    expect(delegates).toEqual(["GPU", "CPU"]);
  });

  it("a face tracker that cannot start is an error, and the camera is let go", async () => {
    mediapipe.createFromOptions.mockRejectedValue(new Error("offline"));
    const a11y = createSdk();

    turnOn(a11y);
    await wait(100);

    expect(a11y.input.getHeadTracking()).toMatchObject({ status: "error", stream: null });
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it("head movements drive actions, from the pose first seen", async () => {
    const a11y = await started();
    await wait(200);
    expect(a11y.input.getHeadTracking()).toMatchObject({ faceVisible: true, yaw: 0 });
    expect(a11y.input.getAxis("look")).toBe(0);

    // 25 degrees is the full range.
    seen = face(25 * DEGREES);
    await wait(1000);
    expect(a11y.input.getHeadTracking().yaw).toBeCloseTo(1, 2);
    expect(a11y.input.getAxis("look")).toBeCloseTo(1, 2);
    expect(a11y.input.isActive("lookRight")).toBe(true);
    expect(a11y.input.isActive("lookLeft")).toBe(false);

    seen = face(-12.5 * DEGREES);
    await wait(1000);
    // Half the range, minus the 15% dead zone, stretched back: (0.5 - 0.15) / 0.85.
    expect(a11y.input.getAxis("look")).toBeCloseTo(-0.412, 2);
    expect(a11y.input.isActive("lookRight")).toBe(false);
  });

  it("a face that just came into view holds still for a moment before it steers", async () => {
    const a11y = createSdk();
    turnOn(a11y);
    await wait(100);

    // The player is still sitting down.
    seen = face(25 * DEGREES);
    await wait(200);
    expect(a11y.input.getHeadTracking()).toMatchObject({ faceVisible: true, yaw: 0 });
    expect(a11y.input.isActive("lookRight")).toBe(false);

    // The pose they settle in is the neutral one.
    await wait(1000);
    expect(a11y.input.getHeadTracking().yaw).toBeCloseTo(0, 1);
    seen = face(0);
    await wait(1000);
    expect(a11y.input.getHeadTracking().yaw).toBeLessThan(-0.9);
    expect(a11y.input.isActive("lookLeft")).toBe(true);
  });

  it("the player's dead zone and sensitivity apply to the head too", async () => {
    const a11y = await started();
    await wait(200);
    seen = face(5 * DEGREES);
    await wait(1000);

    a11y.updateConfig({ input: { deadzone: 0.3 } });
    await wait(50);
    expect(a11y.input.getAxis("look")).toBe(0);

    a11y.updateConfig({ input: { deadzone: 0, sensitivity: 2.5 } });
    await wait(50);
    expect(a11y.input.getAxis("look")).toBeCloseTo(0.5, 2);
  });

  it("one call makes the current pose the neutral one", async () => {
    const a11y = await started();
    await wait(200);
    seen = face(15 * DEGREES);
    await wait(1000);
    expect(a11y.input.getAxis("look")).toBeGreaterThan(0.4);

    a11y.input.calibrateHead();
    await wait(50);

    expect(a11y.input.getHeadTracking().yaw).toBeCloseTo(0, 2);
    expect(a11y.input.getAxis("look")).toBe(0);
  });

  it("no face in view means no movement", async () => {
    const a11y = await started();
    await wait(200);
    seen = face(25 * DEGREES);
    await wait(1000);
    expect(a11y.input.isActive("lookRight")).toBe(true);

    const changes = vi.fn();
    a11y.subscribe(changes);
    seen = null;
    await wait(700);
    // The game is told, so it can ask the player to sit in front of the camera.
    expect(changes).toHaveBeenCalledOnce();

    expect(a11y.input.getHeadTracking()).toMatchObject({
      status: "on",
      faceVisible: false,
      yaw: 0,
    });
    expect(a11y.input.getAxis("look")).toBe(0);
    expect(a11y.input.isActive("lookRight")).toBe(false);
  });

  it("a head movement can be given to an action, and has a name", async () => {
    const a11y = await started();
    await wait(200);

    const captured = a11y.input.captureKey();
    seen = face(0, 0, 20 * DEGREES);
    await wait(1000);

    await expect(captured).resolves.toBe("HeadRoll+");
    expect(a11y.input.getKeyLabel("HeadRoll+")).toBe("Tilt head right");
    expect(a11y.input.getKeyLabel("HeadPitch-")).toBe("Lower head");
    // The head movement replaces the action's head movement, not its key.
    a11y.input.rebind("lookRight", ["HeadRoll+"]);
    const lookRight = a11y.input.getActions().find((action) => action.id === "lookRight");
    expect(lookRight?.keys).toEqual(["ArrowRight", "HeadRoll+"]);
  });

  it("turning it off lets go of the camera and the tracker", async () => {
    const a11y = await started();
    seen = face(25 * DEGREES);
    await wait(1000);

    a11y.updateConfig({ input: { webcamHeadTrackingEnabled: false } });
    await wait(100);

    expect(a11y.input.getHeadTracking()).toMatchObject({ status: "off", stream: null });
    expect(track.stop).toHaveBeenCalledOnce();
    expect(mediapipe.landmarker.close).toHaveBeenCalledOnce();
    expect(a11y.input.getAxis("look")).toBe(0);
    // No frame loop is left running.
    const calls = mediapipe.landmarker.detectForVideo.mock.calls.length;
    await wait(500);
    expect(mediapipe.landmarker.detectForVideo.mock.calls.length).toBe(calls);
  });

  it("turned off while it was starting, nothing stays open", async () => {
    const a11y = createSdk();

    turnOn(a11y);
    a11y.updateConfig({ input: { webcamHeadTrackingEnabled: false } });
    await wait(100);

    expect(a11y.input.getHeadTracking().status).toBe("off");
    expect(track.stop).toHaveBeenCalledOnce();
    expect(mediapipe.forVisionTasks).not.toHaveBeenCalled();
  });

  it("dispose lets go of the camera", async () => {
    const a11y = await started();

    a11y.dispose();

    expect(track.stop).toHaveBeenCalledOnce();
    expect(mediapipe.landmarker.close).toHaveBeenCalledOnce();
  });

  it("starts again by itself when the player had left it on", async () => {
    turnOn(createSdk());
    await wait(100);
    sdk?.dispose();
    getUserMedia.mockClear();

    const a11y = createSdk();
    await wait(100);

    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(a11y.input.getHeadTracking().status).toBe("on");
  });
});
