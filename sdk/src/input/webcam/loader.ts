import type { FacePoint } from "./pose.js";

/** The version SuperAble is built and tested with (its dependency is pinned to it). */
export const MEDIAPIPE_VERSION = "1.5.0";

/** Where the library's WebAssembly files and the face model come from, unless the game hosts them. */
export const DEFAULT_WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
export const DEFAULT_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

/** The part of MediaPipe's Face Landmarker that head-tracking uses. */
export interface FaceLandmarkerLike {
  detectForVideo(
    video: HTMLVideoElement,
    timestampMs: number
  ): { readonly faceLandmarks?: ReadonlyArray<ReadonlyArray<FacePoint>> };
  close(): void;
}

interface VisionModule {
  FilesetResolver: { forVisionTasks(basePath?: string): Promise<unknown> };
  FaceLandmarker: {
    createFromOptions(fileset: unknown, options: unknown): Promise<FaceLandmarkerLike>;
  };
}

/**
 * Downloads MediaPipe's vision library, its WebAssembly files and the face model, and starts a
 * Face Landmarker. This is the only place that imports `@mediapipe/tasks-vision`, with a
 * dynamic `import()`: nothing of it is downloaded until a player turns webcam head-tracking on
 * and the camera is available.
 */
export async function loadFaceLandmarker(
  wasmUrl: string,
  modelUrl: string
): Promise<FaceLandmarkerLike> {
  const vision = (await import("@mediapipe/tasks-vision")) as unknown as VisionModule;
  const fileset = await vision.FilesetResolver.forVisionTasks(wasmUrl);
  const create = (delegate: "GPU" | "CPU"): Promise<FaceLandmarkerLike> =>
    vision.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: modelUrl, delegate },
      runningMode: "VIDEO",
      numFaces: 1,
    });
  try {
    // Faster, and leaves the processor to the game.
    return await create("GPU");
  } catch {
    return create("CPU");
  }
}
