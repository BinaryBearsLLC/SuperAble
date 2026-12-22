import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import {
  getColorMatrix,
  gradeColor,
  IDENTITY,
  linearToSrgb,
  srgbToLinear,
} from "../../src/visual/color.js";
import type { Grade, Rgb } from "../../src/visual/color.js";
import { LONGEST_FRAME, SCREEN_RISE_SPEED } from "../../src/visual/flash.js";
import { getThreeFolder, IMPORT_MAP, serveFixture } from "./fixture.js";

/**
 * The visual pass on a real WebGL canvas, with the real Three.js: the pixels a player would
 * see. The fixture "game" is 320 × 180 pixels with a camera that shows 16 × 9 units, so one
 * unit is 20 pixels; its clock is the test's (`window.clock`, in ms).
 */

const FIXTURE = `<!doctype html>
<html>
  <head>${IMPORT_MAP}</head>
  <body style="margin: 0">
    <canvas id="game"></canvas>
    <script type="module">
      import * as THREE from "three";
      import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
      import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
      import { SuperAble } from "/superable.js";

      // Three.js has an output pass since r153; before, games used a gamma-correction pass.
      const createOutputPass = await import("three/addons/postprocessing/OutputPass.js").then(
        ({ OutputPass }) => () => new OutputPass(),
        async () => {
          const { ShaderPass } = await import("three/addons/postprocessing/ShaderPass.js");
          const { GammaCorrectionShader } = await import(
            "three/addons/shaders/GammaCorrectionShader.js"
          );
          return () => new ShaderPass(GammaCorrectionShader);
        }
      );
      const options = new URLSearchParams(location.search);
      const ratio = Number(options.get("ratio") ?? 1);

      window.clock = 1000;
      performance.now = () => window.clock;

      const canvas = document.getElementById("game");
      const renderer = new THREE.WebGLRenderer({
        canvas,
        // Some games create the context themselves.
        ...(options.has("opaque") && {
          context: canvas.getContext("webgl2", { alpha: false, preserveDrawingBuffer: true }),
        }),
        antialias: options.has("antialias"),
        alpha: options.has("alpha"),
        preserveDrawingBuffer: true,
      });
      renderer.setPixelRatio(ratio);
      renderer.setSize(320, 180);
      // Before r152, working in linear light was opt-in.
      const old = !("outputColorSpace" in renderer);
      if (old) {
        THREE.ColorManagement.enabled = true;
        renderer.outputEncoding = THREE.sRGBEncoding;
      }
      const scene = new THREE.Scene();
      scene.background = new THREE.Color();
      const camera = new THREE.OrthographicCamera(-8, 8, 4.5, -4.5, 0.1, 100);
      camera.position.z = 10;
      const sdk = new SuperAble({ renderer, scene, camera });

      const flat = (r, g, b) => new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(r, g, b) });
      Object.assign(window, {
        // The tests call game() to reach this window (their callbacks run in the page).
        game: () => window,
        THREE, renderer, scene, camera, sdk,
        revision: Number(THREE.REVISION),
        // Colours are given in linear light, as the renderer works.
        setBackground: (r, g, b) => scene.background.setRGB(r, g, b),
        /** A 4 × 4 square in the middle of the picture: pixels 120-200 across, 50-130 down. */
        addSquare: () => {
          const square = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), flat(0.05, 0.05, 0.05));
          scene.add(square);
          return square;
        },
        /** A wall in front of the left of the picture, up to pixel 140. */
        addWall: () => {
          const wall = new THREE.Mesh(new THREE.PlaneGeometry(7, 9), flat(0.2, 0.2, 0.2));
          wall.position.set(-4.5, 0, 5);
          scene.add(wall);
          return wall;
        },
        /** A flat rectangle; x, y, w and h in units, what is left over goes to its material. */
        addPlane: ({ w, h, x = 0, y = 0, z = 0, grey = 0.2, side = "FrontSide", parent = scene, ...rest }) => {
          const material = new (rest.transmission ? THREE.MeshPhysicalMaterial : THREE.MeshBasicMaterial)({
            color: new THREE.Color().setRGB(grey, grey, grey),
            side: THREE[side],
            ...rest,
          });
          const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
          plane.position.set(x, y, z);
          parent.add(plane);
          return plane;
        },
        addGroup: () => {
          const group = new THREE.Group();
          scene.add(group);
          return group;
        },
        /** The 4 × 4 square once more, as one black instance of an InstancedMesh. */
        addInstance: () => {
          const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(4, 4), flat(1, 1, 1), 1);
          mesh.setMatrixAt(0, new THREE.Matrix4());
          mesh.setColorAt(0, new THREE.Color(0, 0, 0));
          scene.add(mesh);
          return mesh;
        },
        /** A grey wall whose own shader puts it in front of the left of the picture. */
        addShaderWall: () => {
          const wall = new THREE.Mesh(
            new THREE.PlaneGeometry(7, 9),
            new THREE.ShaderMaterial({
              vertexShader:
                "void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position + vec3(-4.5, 0.0, 5.0), 1.0); }",
              fragmentShader: "void main() { gl_FragColor = vec4(vec3(0.5), 1.0); }",
            })
          );
          wall.frustumCulled = false;
          scene.add(wall);
          return wall;
        },
        /** A grey square in front of the middle that the player sees through or past. */
        addOpening: (kind) => {
          const front = window.addPlane({ w: 6, h: 6, z: 3 });
          front.frustumCulled = false;
          if (kind === "hashed holes") {
            const alphaMap = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
            alphaMap.needsUpdate = true;
            front.material = new THREE.MeshBasicMaterial({ alphaMap, alphaHash: true });
          } else if (kind === "a class of materials") {
            class Moved extends THREE.MeshBasicMaterial {
              onBeforeCompile(shader) {
                shader.vertexShader = shader.vertexShader.replace(
                  "#include <begin_vertex>",
                  "vec3 transformed = position + vec3(100.0, 0.0, 0.0);"
                );
              }
            }
            front.material = new Moved();
          } else {
            // Glass, on a mesh whose list of materials has a cut-out grille too.
            front.geometry.clearGroups();
            front.geometry.addGroup(0, 6, 0);
            front.material = [
              new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.2 }),
              new THREE.MeshBasicMaterial({ alphaTest: 0.5 }),
            ];
          }
        },
        /** A gate in front of the middle (pixels 100-220): open on the left, solid on the right. */
        addGate: (left = 0) => {
          const pixels = new Uint8Array([left, left, left, 255, 255, 255, 255, 255]);
          const alphaMap = new THREE.DataTexture(pixels, 2, 1);
          alphaMap.needsUpdate = true;
          const gate = window.addPlane({ w: 6, h: 6, z: 3, alphaMap, alphaTest: 0.5 });
          return gate;
        },
        /** A wall behind, of a library that keeps what is written to onBeforeCompile (troika). */
        addDerived: () => {
          const wall = window.addPlane({ w: 3, h: 3, x: 5 });
          let kept;
          const compile = (shader) => kept?.(shader);
          Object.defineProperty(wall.material, "onBeforeCompile", {
            get: () => compile,
            set: (next) => {
              kept = next;
            },
          });
          let isDrawn = true;
          Object.defineProperty(wall.material, "colorWrite", {
            get: () => isDrawn,
            set: (next) => {
              isDrawn = next;
            },
          });
          return () => kept !== undefined || !isDrawn;
        },
        /** How many pixels of the picture pass the test. */
        countPixels: (test) => {
          const gl = renderer.getContext();
          const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
          const out = new Uint8Array(width * height * 4);
          renderer.setRenderTarget(null);
          gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, out);
          let count = 0;
          for (let i = 0; i < out.length; i += 4) count += test(out[i], out[i + 1], out[i + 2]) ? 1 : 0;
          return count;
        },
        /** How many pixels have the colour of a line, looking at the scene from the side. */
        countLine: (color) => {
          sdk.camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100);
          sdk.camera.position.set(7, 3, 9);
          sdk.camera.lookAt(0, 0, 0);
          sdk.render();
          return window.countPixels((...rgb) => rgb.every((value, i) => Math.abs(value - color[i]) < 3));
        },
        /** A lamp lit through a value the game added to Three.js's shader (pixel 260, 90). */
        addLamp: (keeps) => {
          const lamp = window.addPlane({ w: 3, h: 3, x: 5 });
          let kept;
          lamp.material.onBeforeCompile = (shader) => {
            shader.uniforms.uGlow = { value: 0 };
            shader.fragmentShader =
              "uniform float uGlow;" +
              shader.fragmentShader.replace(
                "#include <dithering_fragment>",
                "gl_FragColor = vec4(uGlow, 0.0, 0.0, 1.0);"
              );
            if (keeps === "the last value") kept = shader.uniforms.uGlow;
            else if (keeps === "the first shader") kept ??= shader.uniforms.uGlow;
          };
          return (value) => {
            kept.value = value;
          };
        },
        /** A button in the plane of a wall seen at an angle, kept visible by polygonOffset. */
        addWallButton: () => {
          sdk.camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100);
          sdk.camera.position.z = 10;
          const wall = window.addPlane({ w: 9, h: 7 });
          wall.rotation.set(0.3, 0.6, 0.2);
          const offset = { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 };
          const button = window.addPlane({ w: 3, h: 3, x: 0.37, y: 0.21, grey: 0, parent: wall, ...offset });
          const count = () => window.countPixels((r, g, b) => Math.max(r, g, b) < 3);
          return { button, count };
        },
        /** Average brightness (linear) of the pixels of one row, from x1 to x2. */
        rowMean: (y, x1, x2) => {
          let sum = 0;
          for (let x = x1; x < x2; x += 1) {
            const v = window.pixel(x, y)[1] / 255;
            sum += v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
          }
          return sum / (x2 - x1);
        },
        createCamera: (x) => {
          const other = camera.clone();
          other.position.x = x;
          return other;
        },
        /** Viewport, scissor, clear colour and the like: what a game may rely on. */
        readState: () => {
          const list = (vector) => vector.toArray();
          const color = renderer.getClearColor(new THREE.Color());
          return {
            viewport: list(renderer.getViewport(new THREE.Vector4())),
            scissor: list(renderer.getScissor(new THREE.Vector4())),
            scissorTest: renderer.getScissorTest(),
            clear: [color.r, color.g, color.b, renderer.getClearAlpha()],
            autoClear: renderer.autoClear,
            toneMapping: renderer.toneMapping,
            target: renderer.getRenderTarget(),
            shadows: renderer.shadowMap.autoUpdate,
            background: scene.background !== null,
            overrideMaterial: scene.overrideMaterial,
            matrices: scene.matrixWorldAutoUpdate,
            counts: renderer.info.autoReset,
          };
        },
        /** The colour of one pixel of the picture (in CSS pixels), as the player sees it. */
        pixel: (x, y) => {
          const gl = renderer.getContext();
          const out = new Uint8Array(4);
          renderer.setRenderTarget(null);
          const size = renderer.getDrawingBufferSize(new THREE.Vector2());
          const scale = size.x / renderer.domElement.clientWidth;
          const half = Math.floor(scale / 2);
          gl.readPixels(x * scale + half, size.y - 1 - (y * scale + half), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
          return Array.from(out).slice(0, options.has("alpha") ? 4 : 3);
        },
        /** The red channel of a row of the picture, in pixels of the graphics card. */
        readRow: (y) => {
          const gl = renderer.getContext();
          const out = new Uint8Array(gl.drawingBufferWidth * 4);
          renderer.setRenderTarget(null);
          gl.readPixels(0, y, gl.drawingBufferWidth, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
          return Array.from(out).filter((_, index) => index % 4 === 0);
        },
        /** A class of the game with its own drawing hook, as a method. */
        addMirror: () => {
          class Mirror extends THREE.Mesh {
            calls = 0;
            onBeforeRender(...[, , , , material]) {
              // Works only with the material the game gave it.
              if (material !== this.material || !material.userData.isMirror) throw new Error("not mine");
              this.calls += 1;
            }
          }
          const mirror = new Mirror(new THREE.PlaneGeometry(4, 4), flat(0.05, 0.05, 0.05));
          mirror.material.userData.isMirror = true;
          scene.add(mirror);
          return mirror;
        },
        /** A game with its own EffectComposer; SuperAble's passes come last. */
        createComposer: ({ withPasses = true } = {}) => {
          const composer = new EffectComposer(renderer);
          composer.addPass(new RenderPass(scene, camera));
          // A game that works in display colours has no output pass in older versions.
          if (!old || renderer.outputEncoding === THREE.sRGBEncoding) {
            composer.addPass(createOutputPass());
          }
          if (withPasses) for (const pass of sdk.visual.getPasses()) composer.addPass(pass);
          return composer;
        },
        /** The set-up of older games: colours are display values from start to end. */
        useDisplayColors: () => {
          THREE.ColorManagement.enabled = false;
          if (old) renderer.outputEncoding = THREE.LinearEncoding;
          else renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
        },
      });
    </script>
  </body>
</html>`;

/** Opens the fixture game with the Three.js version of the running test project. */
async function openGame(page: Page, query = ""): Promise<void> {
  const packageName = test.info().project.metadata.three as string | undefined;
  await serveFixture(page, FIXTURE, getThreeFolder(packageName), query);
  await page.waitForFunction(() => "sdk" in window);
}

type Bytes = [number, number, number];

interface FixtureObject {
  visible: boolean;
  material: unknown;
  parent: unknown;
  position: { x: number; z: number };
  scale: { set(x: number, y: number, z: number): void };
  layers: { mask: number };
  renderOrder: number;
  onBeforeRender: () => void;
}

interface FixtureWindow {
  clock: number;
  revision: number;
  sdk: {
    camera: unknown;
    render: () => void;
    updateConfig: (patch: unknown) => void;
    togglePreset: (id: string, on?: boolean) => void;
    visual: {
      tag: (object: unknown, role: string) => void;
      untag: (object: unknown) => void;
      applyToCanvas: (options?: {
        insets?: Array<{ x: number; y: number; width: number; height: number }> | undefined;
      }) => void;
      getPasses: () => Array<{ enabled: boolean; dispose: () => void }>;
      shouldReduceMotion: () => boolean;
      setOutlineStyle: (style: unknown) => void;
    };
  };
  // The real Three.js; only what the tests use is described.
  THREE: {
    ACESFilmicToneMapping: number;
    Plane: new (normal: unknown, constant: number) => unknown;
    Vector3: new (x: number, y: number, z: number) => unknown;
    Color: new () => { setRGB(r: number, g: number, b: number): unknown };
    SpriteMaterial: new (options: object) => unknown;
    Sprite: new (material: unknown) => FixtureObject;
  };
  renderer: {
    render: (scene: unknown, camera: unknown) => void;
    toneMapping: number;
    toneMappingExposure: number;
    localClippingEnabled: boolean;
    domElement: HTMLCanvasElement;
    setSize: (width: number, height: number, updateStyle?: boolean) => void;
    setViewport: (x: number, y: number, width: number, height: number) => void;
    setScissor: (x: number, y: number, width: number, height: number) => void;
    setScissorTest: (on: boolean) => void;
    setClearColor: (color: number, alpha: number) => void;
    forceContextLoss: () => void;
    forceContextRestore: () => void;
    getContext: () => { isContextLost: () => boolean };
    info: { render: { calls: number } };
  };
  useDisplayColors: () => void;
  scene: {
    background: unknown;
    add: (child: unknown) => void;
    remove: (child: unknown) => void;
    children: FixtureObject[];
  };
  camera: unknown;
  setBackground: (r: number, g: number, b: number) => void;
  addSquare: () => FixtureObject;
  addWall: () => FixtureObject;
  addPlane: (options: { w: number; h: number } & Record<string, unknown>) => FixtureObject;
  addGroup: () => FixtureObject;
  addInstance: () => FixtureObject;
  addShaderWall: () => FixtureObject;
  addOpening: (kind: string) => void;
  addGate: (left?: number) => FixtureObject;
  addDerived: () => () => boolean;
  countLine: (color: Bytes) => number;
  addLamp: (keeps: string) => (value: number) => void;
  addWallButton: () => { button: FixtureObject; count: () => number };
  createCamera: (x: number) => unknown;
  readState: () => Record<string, unknown>;
  pixel: (x: number, y: number) => Bytes;
  rowMean: (y: number, x1: number, x2: number) => number;
  readRow: (y: number) => number[];
  addMirror: () => FixtureObject & { calls: number };
  createComposer: (options?: { withPasses: boolean }) => { render: () => void };
  square: FixtureObject;
}

/** Runs in the page (page.evaluate serializes callbacks, so no outer variables). */
const game = (): FixtureWindow => window as unknown as FixtureWindow;

/** What a linear colour looks like on screen, as bytes. */
const shown = (color: Rgb): Bytes =>
  color.map((channel) => Math.round(linearToSrgb(Math.min(1, channel)) * 255)) as Bytes;

function expectColor(actual: Bytes, expected: Bytes, tolerance = 3): void {
  actual.forEach((channel, index) => {
    expect(
      Math.abs(channel - (expected[index] ?? 0)),
      `got ${String(actual)}, expected ${String(expected)}`
    ).toBeLessThanOrEqual(tolerance);
  });
}

/** Draws one frame of a plain background with the given visual settings; returns its colour. */
async function drawBackground(page: Page, color: Rgb, visual: object): Promise<Bytes> {
  return page.evaluate(
    ([background, settings]) => {
      game().setBackground(...background);
      game().sdk.updateConfig({ visual: settings });
      game().sdk.render();
      return game().pixel(160, 90);
    },
    [color, visual] as const
  );
}

/** Console errors and warnings of the page: a shader that does not compile shows up here. */
let problems: string[] = [];

test.beforeEach(async ({ page }) => {
  problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    const text = message.text();
    // Reading pixels back is slow, and the driver says so: only the tests do that.
    if (text.includes("GPU stall due to ReadPixels")) return;
    // Three.js before r153 has no output pass file: the fixture then does without.
    if (text.includes("status of 404")) return;
    // Firefox has a warning of its own for the test that loses the graphics card.
    if (text.includes("WebGL context was lost")) return;
    if (message.type() === "error" || message.type() === "warning") problems.push(text);
  });
  await openGame(page);
});

test.afterEach(() => {
  expect(problems).toEqual([]);
});

test("with the visual settings off, render() is the game's own picture", async ({ page }) => {
  const result = await page.evaluate(() => {
    game().setBackground(0.3, 0.5, 0.1);
    game().addSquare();
    game().renderer.render(game().scene, game().camera);
    const own = [game().pixel(20, 20), game().pixel(160, 90)];
    game().sdk.render();
    return {
      own,
      superable: [game().pixel(20, 20), game().pixel(160, 90)],
      enabled: game().sdk.visual.getPasses()[0]?.enabled,
    };
  });

  expect(result.superable).toEqual(result.own);
  expect(result.enabled).toBe(false);
});

test.describe("colour filter, brightness and contrast", () => {
  const plain: Grade = { matrix: IDENTITY, brightness: 1, contrast: 1 };
  /** The picture on the canvas is 8-bit display colours: the reference starts from those. */
  const expected = (color: Rgb, grade: Grade): Bytes =>
    shown(
      gradeColor(shown(color).map((byte) => srgbToLinear(byte / 255)) as unknown as Rgb, grade)
    );

  for (const mode of ["protanopia", "deuteranopia", "tritanopia"] as const) {
    test(`${mode}: the picture is filtered as computed`, async ({ page }) => {
      for (const color of [
        [0.6, 0.264, 0.299],
        [0.1, 0.405, 0.292],
        [0.319, 0.364, 0.05],
      ] as Rgb[]) {
        const pixel = await drawBackground(page, color, { colorblindMode: mode });
        expectColor(pixel, expected(color, { ...plain, matrix: getColorMatrix(mode) }));
      }
      // Greys stay as they are.
      expectColor(
        await drawBackground(page, [0.2, 0.2, 0.2], { colorblindMode: mode }),
        [124, 124, 124]
      );
    });
  }

  test("brightness and contrast change the picture as computed", async ({ page }) => {
    const color: Rgb = [0.3, 0.05, 0.6];
    for (const settings of [
      { brightness: 0.5, contrast: 1 },
      { brightness: 1.5, contrast: 1 },
      { brightness: 1, contrast: 1.5 },
      { brightness: 1, contrast: 0.5 },
      { brightness: 0.9, contrast: 1.25 },
    ]) {
      const pixel = await drawBackground(page, color, settings);
      expectColor(pixel, expected(color, { ...plain, ...settings }));
    }
  });

  test("back to the defaults, the picture is the game's again", async ({ page }) => {
    const filtered = await drawBackground(page, [0.6, 0.264, 0.299], {
      colorblindMode: "protanopia",
      brightness: 0.7,
    });
    const plainAgain = await drawBackground(page, [0.6, 0.264, 0.299], {
      colorblindMode: "none",
      brightness: 1,
    });

    expect(filtered).not.toEqual(plainAgain);
    expectColor(plainAgain, shown([0.6, 0.264, 0.299]), 1);
  });

  test("a game with tone mapping keeps its own picture", async ({ page }) => {
    const result = await page.evaluate(() => {
      const { renderer, THREE } = game();
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      game().addSquare();
      game().setBackground(0.2, 0.4, 0.6);
      renderer.render(game().scene, game().camera);
      const own = [game().pixel(20, 20), game().pixel(160, 90)];
      // A setting that changes next to nothing: the pass runs, the picture stays.
      game().sdk.updateConfig({ visual: { brightness: 0.999 } });
      game().sdk.render();
      const superable = [game().pixel(20, 20), game().pixel(160, 90)];
      return { own, superable, toneMapping: renderer.toneMapping === THREE.ACESFilmicToneMapping };
    });

    expectColor(result.superable[0]!, result.own[0]!, 1);
    expectColor(result.superable[1]!, result.own[1]!, 1);
    expect(result.toneMapping).toBe(true);
  });
});

test.describe("flash limiter", () => {
  /** Draws frames 16 ms apart with these background brightnesses; returns the red channel of each. */
  const frames = (page: Page, levels: number[], gap = 16): Promise<number[]> =>
    page.evaluate(
      ([list, milliseconds]) => {
        return list.map((level) => {
          game().clock += milliseconds;
          game().setBackground(level, level, level);
          game().sdk.render();
          return game().pixel(160, 90)[0];
        });
      },
      [levels, gap] as const
    );

  const byte = (linear: number): number => Math.round(linearToSrgb(linear) * 255);

  /** The most flashes in any one second (60 frames): rises of 0.1 or more after such a fall. */
  const countFlashes = (levels: number[]): number => {
    const rises: number[] = [];
    let low = levels[0]!;
    let high = levels[0]!;
    let isUp = false;
    levels.forEach((level, frame) => {
      if (isUp) {
        high = Math.max(high, level);
        if (high - level >= 0.1) {
          isUp = false;
          low = level;
        }
      } else {
        low = Math.min(low, level);
        if (level - low >= 0.1) {
          isUp = true;
          high = level;
          rises.push(frame);
        }
      }
    });
    return Math.max(
      0,
      ...rises.map((from) => rises.filter((at) => at >= from && at < from + 60).length)
    );
  };
  /** The most the whole screen may brighten in one of these frames. */
  const STEP = SCREEN_RISE_SPEED * 0.016;

  test.beforeEach(async ({ page }) => {
    await page.evaluate(() => {
      game().sdk.updateConfig({ visual: { antiFlashEnabled: true } });
    });
  });

  test("a white flash on a dark screen is cut to a mild one", async ({ page }) => {
    const result = await frames(page, [0, 0, 0, 1, 1, 0, 0]);

    expect(result.slice(0, 3)).toEqual([0, 0, 0]);
    expect(Math.abs(result[3]! - byte(STEP))).toBeLessThanOrEqual(2);
    expect(Math.abs(result[4]! - byte(2 * STEP))).toBeLessThanOrEqual(2);
    // Dark again at once.
    expect(result.slice(5)).toEqual([0, 0]);
  });

  test("a strobe over the whole screen is nearly gone after a moment", async ({ page }) => {
    // 10 flashes a second: three frames white, three frames black.
    const strobe = Array.from({ length: 180 }, (_, frame) => (frame % 6 < 3 ? 0 : 1));

    const result = await frames(page, strobe);

    expect(Math.max(...result.slice(0, 60))).toBeLessThanOrEqual(byte(3 * STEP) + 2);
    expect(Math.max(...result.slice(90))).toBeLessThan(byte(0.05));
  });

  test("the picture is whole again two thirds of a second after a cut to a bright scene", async ({
    page,
  }) => {
    const result = await frames(page, [0, 0, ...Array.from({ length: 42 }, () => 1)]);

    // Half-way there after a third of a second.
    expect(Math.abs(result[1 + 21]! - byte(0.5))).toBeLessThanOrEqual(3);
    expect(result[1 + 42]).toBe(255);
  });

  test("the same flash with the limiter off is a full flash", async ({ page }) => {
    await page.evaluate(() => {
      game().sdk.updateConfig({ visual: { antiFlashEnabled: false } });
    });

    expect(await frames(page, [0, 0, 0, 1, 0])).toEqual([0, 0, 0, 255, 0]);
  });

  test("a steady or slowly changing picture is not touched", async ({ page }) => {
    const levels = Array.from({ length: 40 }, (_, index) => 0.5 + Math.max(0, index - 10) * 0.01);

    const limited = await frames(page, levels);
    await page.evaluate(() => {
      game().sdk.updateConfig({ visual: { antiFlashEnabled: false } });
    });

    expect(limited).toEqual(await frames(page, levels));
  });

  test("a flash in a part of the screen leaves the rest exactly as it was", async ({ page }) => {
    // Bars that cover about a third of the picture flash white and black on a lit scene.
    const result = await page.evaluate(() => {
      game().setBackground(0.6, 0.6, 0.6);
      const bars = Array.from({ length: 13 }, (_, index) =>
        game().addPlane({ w: 0.4, h: 9, x: -7.4 + index * 1.2, z: 1, grey: 1 })
      );
      const black = Array.from({ length: 13 }, (_, index) =>
        game().addPlane({ w: 0.4, h: 9, x: -7.4 + index * 1.2, z: 2, grey: 0 })
      );
      const bar: number[] = [];
      const still: number[] = [];
      for (let frame = 0; frame < 150; frame += 1) {
        game().clock += 16;
        black.forEach((plane) => (plane.visible = frame % 6 < 3));
        game().sdk.render();
        // The seventh bar is 156 to 164 pixels across; 170 is background.
        bar.push(game().pixel(156 + 2, 90)[0]);
        still.push(game().pixel(170, 90)[0]);
      }
      return { bar, still, bars: bars.length };
    });

    expect(new Set(result.still)).toEqual(new Set([byte(0.6)]));
    expect(Math.max(...result.bar.slice(90))).toBeLessThan(byte(0.15));
  });

  test("what moves next to a strobe does not flicker with it, and stays bright further away", async ({
    page,
  }) => {
    // A strobe of 100 × 80 pixels, 10 times a second, on stripes that scroll.
    const drawAll = (limited: boolean): Promise<{ near: number[]; away: number[] }> =>
      page.evaluate((antiFlashEnabled) => {
        const { sdk, scene, addPlane, rowMean } = game();
        sdk.updateConfig({ visual: { antiFlashEnabled } });
        for (const child of [...scene.children]) scene.remove(child);
        game().setBackground(0, 0, 0);
        const stripes = game().addGroup();
        for (let index = 0; index < 86; index += 1) {
          addPlane({ w: 0.1, h: 9, x: -8.55 + index * 0.2, grey: 1, parent: stripes });
        }
        const patch = { w: 5, h: 4, x: -0.5, y: 0.5 };
        const white = addPlane({ ...patch, z: 1, grey: 1 });
        addPlane({ ...patch, z: 0.5, grey: 0 });
        const near: number[] = [];
        const away: number[] = [];
        for (let frame = 0; frame < 150; frame += 1) {
          game().clock += 1000 / 60;
          white.visible = frame % 6 >= 3;
          stripes.position.x = (frame % 4) * 0.05;
          sdk.render();
          // The region at the right of the strobe, and one four regions further.
          near.push(rowMean(90, 200, 220));
          away.push(rowMean(90, 280, 300));
        }
        return { near, away };
      }, limited);

    const free = await drawAll(false);
    const limited = await drawAll(true);

    expect(countFlashes(free.near)).toBe(0);
    expect(countFlashes(limited.near)).toBeLessThanOrEqual(3);
    expect(Math.min(...limited.away)).toBeGreaterThan(0.45);
  });

  test("something bright that moves across the screen stays as bright as it is", async ({
    page,
  }) => {
    const result = await page.evaluate(() => {
      game().setBackground(0, 0, 0);
      const box = game().addPlane({ w: 4, h: 4, x: -5, grey: 1 });
      const middle: number[] = [];
      const front: number[] = [];
      const back: number[] = [];
      for (let frame = 0; frame < 120; frame += 1) {
        game().clock += 16;
        // 90 pixels a second: about four regions.
        box.position.x = -5 + frame * 0.072;
        game().sdk.render();
        const center = Math.round(160 + box.position.x * 20);
        middle.push(game().pixel(center, 90)[0]);
        front.push(game().pixel(center + 36, 90)[0]);
        back.push(game().pixel(center - 36, 90)[0]);
      }
      return { middle, front, back };
    });

    expect(Math.min(...result.middle)).toBe(255);
    expect(Math.min(...result.back)).toBe(255);
    expect(Math.min(...result.front)).toBeGreaterThanOrEqual(byte(0.9));
  });

  test("a fine pattern that scrolls is not taken for a flash", async ({ page }) => {
    // White stripes 2 pixels wide every 5 pixels, one pixel further each frame.
    const means = await page.evaluate(() => {
      game().setBackground(0, 0, 0);
      const stripes = game().addGroup();
      for (let index = 0; index < 72; index += 1) {
        game().addPlane({ w: 0.1, h: 9, x: -9 + index * 0.25, grey: 1, parent: stripes });
      }
      const row: number[] = [];
      for (let frame = 0; frame < 40; frame += 1) {
        game().clock += 16;
        stripes.position.x = (frame % 5) * 0.05;
        game().sdk.render();
        row.push(game().rowMean(90, 60, 260));
      }
      return row;
    });

    expect(means.map((mean) => mean.toFixed(3))).toEqual(means.map(() => "0.400"));
  });

  test("a flash of saturated red is held back like a white one", async ({ page }) => {
    // Pure red is only a fifth as bright as white, but no less dangerous.
    const reds = await page.evaluate(() =>
      Array.from({ length: 150 }, (_, frame) => {
        game().clock += 16;
        game().setBackground(frame % 6 < 3 ? 0 : 1, 0, 0);
        game().sdk.render();
        return game().pixel(160, 90)[0];
      })
    );

    expect(Math.max(...reds.slice(90))).toBeLessThan(byte(0.06));
  });

  test("a red flash on a dim scene does not become a dark blink", async ({ page }) => {
    // The colours of the first game it was tried in: a brown room, and red over it at 55%.
    const lights = await page.evaluate(() => {
      const linear = (value: number): number =>
        value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      const show = (color: number[]): { light: number; red: number } => {
        game().clock += 16;
        const [r = 0, g = 0, b = 0] = color.map((value) => linear(value / 255));
        game().setBackground(r, g, b);
        game().sdk.render();
        const [red = 0, green = 0, blue = 0] = game()
          .pixel(160, 90)
          .map((value) => linear(value / 255));
        return { light: 0.2126 * red + 0.7152 * green + 0.0722 * blue, red: red - green - blue };
      };
      return Array.from({ length: 70 }, (_, frame) =>
        show(frame < 10 || frame >= 60 ? [77, 56, 63] : [175, 45, 42])
      );
    });

    const room = lights[9]!;
    const during = lights.slice(10, 60);
    expect(Math.min(...during.map(({ light }) => light))).toBeGreaterThan(room.light * 0.95);
    // The red comes in step by step, and is all there in the end.
    expect(during[0]!.red).toBeLessThan(0.02);
    during.slice(1).forEach(({ red }, index) => {
      expect(red).toBeGreaterThan(during[index]!.red - 0.003);
    });
    expect(during.at(-1)!.red).toBeCloseTo(0.374, 1);
  });

  test("a frame after a long stall is limited too", async ({ page }) => {
    await frames(page, [0, 0, 0]);

    // The game freezes for a second and a half, then shows an explosion.
    const [flash] = await frames(page, [1], 1500);

    expect(flash).toBeLessThanOrEqual(byte(SCREEN_RISE_SPEED * LONGEST_FRAME) + 2);
  });

  test("a new canvas size does not let a flash through", async ({ page }) => {
    await frames(page, [0, 0, 0]);
    await page.evaluate(() => {
      game().renderer.setSize(400, 200);
    });

    const [flash, dark] = await frames(page, [1, 0]);

    expect(Math.abs(flash! - byte(STEP))).toBeLessThanOrEqual(2);
    expect(dark).toBe(0);
  });

  test("the pass can be freed and used again, with the same picture", async ({ page }) => {
    const before = await frames(page, [0.5, 0.5, 0.5]);
    await page.evaluate(() => {
      game().sdk.visual.getPasses()[0]?.dispose();
    });

    expect(await frames(page, [0.5, 0.5])).toEqual(before.slice(0, 2));
  });

  test("the picture is there at once after the graphics card was lost", async ({ page }) => {
    const before = await frames(page, [0.5, 0.5]);
    await page.evaluate(() => {
      game().renderer.forceContextLoss();
    });
    await page.waitForFunction(() => game().renderer.getContext().isContextLost());
    await page.evaluate(() => {
      game().clock += 16;
      game().sdk.render();
      game().renderer.forceContextRestore();
    });
    await page.waitForFunction(() => !game().renderer.getContext().isContextLost());

    expect(await frames(page, [0.5, 0.5])).toEqual(before);
  });
});

test.describe("outlines around tagged objects", () => {
  const VERMILLION: Bytes = [213, 94, 0];
  const SKY_BLUE: Bytes = [86, 180, 233];
  const BACKGROUND: Rgb = [0.5, 0.5, 0.5];

  test.beforeEach(async ({ page }) => {
    await page.evaluate(() => {
      game().setBackground(0.5, 0.5, 0.5);
      game().square = game().addSquare();
      game().sdk.updateConfig({ visual: { highContrastOutline: true } });
    });
  });

  /** Pixels on the row through the middle of the square, around its left edge (at 120). */
  const leftEdge = (page: Page): Promise<Record<string, Bytes>> =>
    page.evaluate(() => {
      game().sdk.render();
      return {
        far: game().pixel(108, 90),
        edge: game().pixel(116, 90),
        line: game().pixel(118, 90),
        inside: game().pixel(125, 90),
        above: game().pixel(160, 48),
      };
    });

  test("nothing is outlined until the game tags something", async ({ page }) => {
    const pixels = await leftEdge(page);

    expectColor(pixels.line!, shown(BACKGROUND));
    expect(await page.evaluate(() => game().sdk.visual.getPasses()[0]?.enabled)).toBe(false);
  });

  test("a tagged object gets a line in its role's colour, with a dark edge", async ({ page }) => {
    await page.evaluate(() => {
      game().sdk.visual.tag(game().square, "enemy");
    });

    const pixels = await leftEdge(page);

    expectColor(pixels.line!, VERMILLION);
    expectColor(pixels.above!, VERMILLION);
    expectColor(pixels.edge!, [0, 0, 0], 8);
    // The object itself and the rest of the picture are untouched.
    expectColor(pixels.inside!, shown([0.05, 0.05, 0.05]));
    expectColor(pixels.far!, shown(BACKGROUND));
  });

  test("each role has its colour, and the game can change colours and width", async ({ page }) => {
    await page.evaluate(() => {
      game().sdk.visual.tag(game().square, "goal");
    });
    expectColor((await leftEdge(page)).line!, SKY_BLUE);

    await page.evaluate(() => {
      game().sdk.visual.setOutlineStyle({ colors: { goal: "#0000ff" }, width: 8 });
    });
    const pixels = await leftEdge(page);

    expectColor(pixels.line!, [0, 0, 255]);
    // Wider: the line now reaches further out, and a dark colour gets a white edge.
    expectColor(pixels.edge!, [0, 0, 255]);
    expectColor(await page.evaluate(() => game().pixel(111, 90)), [255, 255, 255], 8);
  });

  test("the outline stops where something is in front of the object", async ({ page }) => {
    const pixels = await page.evaluate(() => {
      game().sdk.visual.tag(game().square, "enemy");
      game().addWall();
      game().sdk.render();
      return {
        hidden: game().pixel(118, 90),
        visibleSide: game().pixel(202, 90),
        atWall: game().pixel(138, 90),
      };
    });

    // The left edge of the square is behind the wall: the wall shows, with no line on it.
    expectColor(pixels.hidden, shown([0.2, 0.2, 0.2]));
    expectColor(pixels.visibleSide, VERMILLION);
    // What can be seen of the object is outlined, also where the wall cuts it.
    expectColor(pixels.atWall, VERMILLION);
  });

  test("glass, screen effects, sprites and invisible helpers in front do not hide it", async ({
    page,
  }) => {
    const pixels = await page.evaluate(() => {
      const { THREE, scene, addPlane } = game();
      const front = { w: 16, h: 9, z: 5, grey: 0.5 };
      game().sdk.visual.tag(game().square, "enemy");
      addPlane({ ...front, transparent: true, opacity: 0 });
      addPlane({ ...front, transparent: true, opacity: 0, depthWrite: false, depthTest: false });
      addPlane({ ...front, visible: false });
      addPlane({ ...front, transmission: 1, roughness: 0 });
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ opacity: 0 }));
      sprite.position.z = 5;
      sprite.scale.set(16, 9, 1);
      scene.add(sprite);
      game().sdk.render();
      return {
        line: game().pixel(118, 90),
        layers: scene.children.map((child) => child.layers.mask),
      };
    });

    expectColor(pixels.line, VERMILLION);
    // The game's objects are as they were.
    expect(new Set(pixels.layers)).toEqual(new Set([1]));
  });

  test("what hides an object hides its line: walls seen from behind, shapes made in a shader", async ({
    page,
  }) => {
    const lines = await page.evaluate(() => {
      const { scene, sdk, pixel } = game();
      sdk.visual.tag(game().square, "enemy");
      const line = (wall: FixtureObject): Bytes => {
        sdk.render();
        const result = pixel(118, 90);
        scene.remove(wall);
        return result;
      };
      const wall = { w: 7, h: 9, x: -4.5, z: 5, grey: 0.2 };
      return {
        doubleSided: line(game().addPlane({ ...wall, side: "DoubleSide" })),
        // One-sided and seen from the back: the player sees through it, and so do the lines.
        backFacing: line(game().addPlane({ ...wall, side: "BackSide" })),
        shader: line(game().addShaderWall()),
      };
    });

    expectColor(lines.doubleSided, shown([0.2, 0.2, 0.2]));
    expectColor(lines.backFacing, VERMILLION);
    expect(lines.shader).toEqual([128, 128, 128]);
  });

  for (const kind of ["glass of a list", "hashed holes", "a class of materials"]) {
    test(`what is seen through or past an object keeps its line: ${kind}`, async ({ page }) => {
      const isOld = await page.evaluate(() => game().revision < 154);
      test.skip(isOld && kind === "hashed holes", "alphaHash is newer than this Three.js");
      await page.evaluate((opening) => {
        game().addOpening(opening);
        game().sdk.visual.tag(game().square, "enemy");
      }, kind);

      expectColor((await leftEdge(page)).line!, VERMILLION);
    });
  }

  test("something solid in front hides the line of an enemy, also when it is tagged", async ({
    page,
  }) => {
    const lines = await page.evaluate(() => {
      const { addPlane, addSquare, pixel, scene, sdk, square } = game();
      sdk.visual.tag(square, "enemy");
      // A closed door the player can open.
      const door = addPlane({ w: 6, h: 6, z: 3 });
      sdk.visual.tag(door, "interactive");
      sdk.render();
      const enemyFirst = pixel(118, 90);
      scene.remove(square);
      sdk.visual.tag(addSquare(), "enemy");
      sdk.render();
      return { enemyFirst, doorFirst: pixel(118, 90) };
    });

    expectColor(lines.enemyFirst, shown([0.2, 0.2, 0.2]));
    expectColor(lines.doorFirst, shown([0.2, 0.2, 0.2]));
  });

  test("the bars of a tagged gate hide an enemy's line, its holes do not", async ({ page }) => {
    const colors = await page.evaluate(() => {
      const { addGate, pixel, sdk, square } = game();
      sdk.visual.tag(square, "enemy");
      sdk.visual.tag(addGate(), "interactive");
      sdk.render();
      return {
        hole: pixel(118, 90),
        bars: pixel(202, 90),
        // The gate itself has one line, around the whole of it.
        around: pixel(98, 90),
        within: pixel(158, 40),
      };
    });

    expectColor(colors.hole, VERMILLION);
    expectColor(colors.bars, shown([0.2, 0.2, 0.2]));
    expectColor(colors.around, [240, 228, 66]);
    expectColor(colors.within, shown(BACKGROUND));
  });

  test("a cut-out material seen at an angle has the line of a plain one", async ({ page }) => {
    const counts = await page.evaluate(() => {
      const { addGate, addPlane, countLine, scene, sdk } = game();
      const cut = addGate(255);
      sdk.visual.tag(cut, "enemy");
      const result = { cut: countLine([213, 94, 0]), plain: 0 };
      scene.remove(cut);
      sdk.visual.tag(addPlane({ w: 6, h: 6, z: 3 }), "enemy");
      result.plain = countLine([213, 94, 0]);
      return result;
    });

    expect(counts.plain).toBeGreaterThan(500);
    expect(counts.cut).toBe(counts.plain);
  });

  test("a cut-out material just behind a thin wall, seen at an angle, has no line", async ({
    page,
  }) => {
    const count = await page.evaluate(() => {
      const { addGate, addPlane, countLine, scene, sdk, square } = game();
      scene.remove(square);
      const cut = addGate(255);
      cut.position.z = -30;
      addPlane({ w: 40, h: 40, z: -29.95 });
      sdk.visual.tag(cut, "enemy");
      return countLine([213, 94, 0]);
    });

    expect(count).toBe(0);
  });

  test("a material that keeps what is written to it is as it was afterwards", async ({ page }) => {
    const changed = await page.evaluate(() => {
      const isChanged = game().addDerived();
      game().sdk.visual.tag(game().square, "enemy");
      game().sdk.render();
      return isChanged();
    });

    expect(changed).toBe(false);
    expectColor((await leftEdge(page)).line!, VERMILLION);
  });

  test("copies of a model share a material: only the tagged one has a line", async ({ page }) => {
    const lines = await page.evaluate(() => {
      const { addPlane, pixel, scene, sdk, square } = game();
      scene.remove(square);
      const friend = addPlane({ w: 2, h: 2, x: 5, alphaTest: 0.5 });
      const enemy = addPlane({ w: 4, h: 4 });
      enemy.material = friend.material;
      sdk.visual.tag(enemy, "enemy");
      sdk.render();
      return { enemy: pixel(118, 90), friend: pixel(238, 90) };
    });

    expectColor(lines.enemy, VERMILLION);
    expectColor(lines.friend, shown(BACKGROUND));
  });

  for (const keeps of ["the last value", "the first shader"]) {
    test(`values the game added to a shader stay as they are; it keeps ${keeps}`, async ({
      page,
    }) => {
      const lamp = await page.evaluate((kept) => {
        const { addLamp, pixel, sdk, square } = game();
        const light = addLamp(kept);
        sdk.visual.tag(square, "enemy");
        const read = (): number => {
          sdk.render();
          sdk.render();
          return pixel(260, 90)[0];
        };
        sdk.updateConfig({ visual: { highContrastOutline: false } });
        read();
        light(1);
        const before = read();
        sdk.updateConfig({ visual: { highContrastOutline: true } });
        const outlined = read();
        light(0);
        const off = read();
        light(1);
        sdk.updateConfig({ visual: { highContrastOutline: false } });
        return { before, outlined, off, after: read() };
      }, keeps);

      expect(lamp).toEqual({ before: 255, outlined: 255, off: 0, after: 255 });
    });
  }

  test("a button in the plane of a wall has its line around it, not across", async ({ page }) => {
    const pixels = await page.evaluate(() => {
      const { button, count } = game().addWallButton();
      game().sdk.render();
      const plain = count();
      game().sdk.visual.tag(button, "interactive");
      game().sdk.render();
      return { plain, outlined: count() };
    });

    expect(pixels.plain).toBeGreaterThan(1000);
    // Black is the button and, around the line, its dark edge: never less than the button.
    expect(pixels.outlined).toBeGreaterThanOrEqual(pixels.plain);
  });

  test("the line goes around what the player sees of an object, not around hidden helpers", async ({
    page,
  }) => {
    const pixels = await page.evaluate(() => {
      const { addPlane, sdk, pixel } = game();
      game().scene.remove(game().square);
      const enemy = game().addGroup();
      addPlane({ w: 4, h: 4, grey: 0.05, parent: enemy });
      // A hitbox, and a black shell seen from inside (the usual cartoon outline).
      addPlane({ w: 8, h: 8, visible: false, parent: enemy });
      addPlane({ w: 4.2, h: 4.2, z: 1, grey: 0, side: "BackSide", parent: enemy });
      sdk.visual.tag(enemy, "enemy");
      sdk.render();
      return { body: pixel(118, 90), hitbox: pixel(78, 90) };
    });

    expectColor(pixels.body, VERMILLION);
    expectColor(pixels.hitbox, shown(BACKGROUND));
  });

  test("a cage of wires, a backdrop without depth and a wall cut open do not hide it", async ({
    page,
  }) => {
    const lines = await page.evaluate(() => {
      const { THREE, scene, sdk, pixel, addPlane } = game();
      game().renderer.localClippingEnabled = true;
      sdk.visual.tag(game().square, "enemy");
      const wall = { w: 7, h: 9, x: -4.5, z: 5, grey: 0.2 };
      const line = (options: object): Bytes => {
        const plane = addPlane({ ...wall, ...options });
        sdk.render();
        const result = pixel(118, 90);
        scene.remove(plane);
        return result;
      };
      // Keeps what is above, or below, the middle of the picture (row 90).
      const cut = (up: number, y: number): unknown[] => [
        new THREE.Plane(new THREE.Vector3(0, up, 0), y),
      ];
      return {
        wires: line({ wireframe: true }),
        cutAway: line({ clippingPlanes: cut(1, -2) }),
        notThere: line({ clippingPlanes: cut(1, 2) }),
      };
    });

    expectColor(lines.wires, VERMILLION);
    expectColor(lines.cutAway, VERMILLION);
    expectColor(lines.notThere, shown([0.2, 0.2, 0.2]));
  });

  test("what is tagged behind tagged glass, or drawn over everything, keeps its line", async ({
    page,
  }) => {
    const pixels = await page.evaluate(() => {
      const { sdk, pixel, addPlane, scene } = game();
      sdk.visual.tag(game().square, "enemy");
      const glass = addPlane({ w: 8, h: 8, z: 2, grey: 1, transparent: true, opacity: 0.01 });
      sdk.visual.tag(glass, "interactive");
      sdk.render();
      const behind = { enemy: pixel(118, 90), glass: pixel(78, 90) };
      scene.remove(glass);
      // A marker that shows through walls.
      addPlane({ w: 16, h: 9, z: 3, grey: 0.2 });
      const marker = addPlane({ w: 2, h: 2, x: 5, grey: 0.05, depthTest: false });
      sdk.visual.tag(marker, "goal");
      marker.renderOrder = 1;
      sdk.render();
      return { ...behind, marker: pixel(238, 90), hidden: pixel(118, 90) };
    });

    expectColor(pixels.enemy, VERMILLION);
    expectColor(pixels.glass, [240, 228, 66]);
    expectColor(pixels.marker, SKY_BLUE);
    expectColor(pixels.hidden, shown([0.2, 0.2, 0.2]));
  });

  test("a class with its own drawing hook can be tagged, and the hook runs once per frame", async ({
    page,
  }) => {
    const result = await page.evaluate(() => {
      const { sdk, pixel, scene, addMirror } = game();
      scene.remove(game().square);
      const mirror = addMirror();
      sdk.visual.tag(mirror, "enemy");
      sdk.render();
      const line = pixel(118, 90);
      sdk.visual.untag(mirror);
      sdk.visual.tag(game().addPlane({ w: 1, h: 1, x: 5 }), "goal");
      sdk.render();
      return {
        line,
        goal: pixel(248, 90),
        calls: mirror.calls,
        untouched: !Object.prototype.hasOwnProperty.call(mirror, "onBeforeRender"),
      };
    });

    expectColor(result.line, VERMILLION);
    expectColor(result.goal, SKY_BLUE);
    expect(result.calls).toBe(2);
    expect(result.untouched).toBe(true);
  });

  test("a tagged part of a tagged object keeps its own role, and its own looks", async ({
    page,
  }) => {
    const result = await page.evaluate(() => {
      const { sdk, pixel, addPlane } = game();
      const enemy = game().addGroup();
      const body = addPlane({ w: 6, h: 6, z: 1, grey: 0.05, parent: enemy });
      const key = addPlane({ w: 2, h: 2, z: 2, grey: 0.3, parent: enemy });
      const own = [body.material, key.material];
      let calls = 0;
      key.onBeforeRender = () => {
        calls += 1;
      };
      sdk.visual.tag(enemy, "enemy");
      sdk.visual.tag(key, "goal");
      sdk.visual.tag(body, "enemy");
      sdk.render();
      sdk.render();
      const look = { key: pixel(160, 90), body: pixel(110, 90), line: pixel(98, 90) };
      sdk.updateConfig({ visual: { highContrastOutline: false } });
      sdk.render();
      return {
        look,
        after: pixel(160, 90),
        materials: own[0] === body.material && own[1] === key.material,
        calls,
      };
    });

    expectColor(result.look.key, shown([0.3, 0.3, 0.3]));
    expectColor(result.look.body, shown([0.05, 0.05, 0.05]));
    expectColor(result.look.line, VERMILLION);
    expect(result.after).toEqual(result.look.key);
    expect(result.materials).toBe(true);
    // The game's own callback ran for the game's three frames only.
    expect(result.calls).toBe(3);
  });

  test("an enemy in front of a goal has its line all around", async ({ page }) => {
    const pixels = await page.evaluate(() => {
      const { sdk, pixel, addPlane } = game();
      const enemy = addPlane({ w: 1, h: 1, z: 1, grey: 0.02 });
      sdk.visual.tag(game().square, "goal");
      sdk.visual.tag(enemy, "enemy");
      sdk.render();
      // The enemy is 150 to 170 pixels across.
      return {
        enemy: pixel(160, 90),
        left: pixel(148, 90),
        edge: pixel(146, 90),
        goal: pixel(118, 90),
      };
    });

    expectColor(pixels.enemy, shown([0.02, 0.02, 0.02]));
    expectColor(pixels.left, VERMILLION);
    expectColor(pixels.edge, [0, 0, 0], 8);
    expectColor(pixels.goal, SKY_BLUE);
  });

  test("the player's character has its own colour, under the line of an enemy", async ({
    page,
  }) => {
    const pixels = await page.evaluate(() => {
      const { sdk, pixel } = game();
      sdk.visual.tag(game().square, "player");
      const enemy = game().addPlane({ w: 1, h: 1, z: 1, grey: 0.02 });
      sdk.visual.tag(enemy, "enemy");
      sdk.updateConfig({ visual: { highContrastOutline: true } });
      sdk.render();
      return { player: pixel(118, 90), edge: pixel(116, 90), enemy: pixel(148, 90) };
    });

    expectColor(pixels.player, [255, 255, 255]);
    expectColor(pixels.edge, [0, 0, 0], 8);
    expectColor(pixels.enemy, VERMILLION);
  });

  test("no outline crosses a minimap drawn over the main view", async ({ page }) => {
    const result = await page.evaluate(() => {
      const { sdk, renderer, scene, camera, pixel, readState } = game();
      sdk.visual.tag(game().square, "enemy");
      sdk.updateConfig({ visual: { highContrastOutline: true } });
      const draw = (
        insets?: Array<{ x: number; y: number; width: number; height: number }>
      ): void => {
        renderer.render(scene, camera);
        sdk.visual.applyToCanvas({ insets });
      };
      draw();
      const without = [pixel(118, 60), pixel(118, 120)];
      const before = readState();
      // The lower left corner of the canvas: 125 across, 70 up (pixels are counted from the top).
      draw([{ x: 0, y: 0, width: 125, height: 70 }]);
      return {
        without,
        with: [pixel(118, 60), pixel(118, 109), pixel(118, 110), pixel(118, 120)],
        stateKept: JSON.stringify(readState()) === JSON.stringify(before),
      };
    });

    for (const color of result.without) {
      expectColor(color, VERMILLION);
    }
    const [above, last, first, inside] = result.with;
    expectColor(above!, VERMILLION);
    expectColor(last!, VERMILLION);
    expectColor(first!, shown(BACKGROUND));
    expectColor(inside!, shown(BACKGROUND));
    expect(result.stateKept).toBe(true);
  });

  test("copies of an InstancedMesh are outlined whatever their colour", async ({ page }) => {
    await page.evaluate(() => {
      game().scene.remove(game().square);
      game().sdk.visual.tag(game().addInstance(), "enemy");
    });

    expectColor((await leftEdge(page)).line!, VERMILLION);
  });

  test("a wide line around something thin has no holes", async ({ page }) => {
    await openGame(page, "?ratio=2");
    const row = await page.evaluate(() => {
      const { sdk, pixel } = game();
      game().setBackground(0.5, 0.5, 0.5);
      // One pixel wide: the 160th.
      const pole = game().addPlane({ w: 0.05, h: 6, x: 0.025, grey: 0.02 });
      sdk.visual.tag(pole, "enemy");
      sdk.visual.setOutlineStyle({ width: 8 });
      sdk.updateConfig({ visual: { highContrastOutline: true } });
      sdk.render();
      return Array.from({ length: 12 }, (_, index) => pixel(161 + index, 90));
    });

    row.slice(0, 8).forEach((color) => expectColor(color, VERMILLION));
    expectColor(row[8]!, [0, 0, 0], 8);
    expectColor(row[11]!, shown(BACKGROUND));
  });

  test("the line follows a game that draws to a part of the canvas, and leaves its set-up alone", async ({
    page,
  }) => {
    const result = await page.evaluate(() => {
      const { sdk, renderer, pixel, readState } = game();
      sdk.visual.tag(game().square, "enemy");
      sdk.updateConfig({ visual: { antiFlashEnabled: true, brightness: 0.999 } });
      renderer.setClearColor(0x336699, 0.5);
      renderer.setScissor(0, 0, 160, 180);
      renderer.setScissorTest(true);
      // The left half only: everything is half as wide, the square 60 to 100 pixels across.
      renderer.setViewport(0, 0, 160, 180);
      const before = readState();
      sdk.render();
      return { line: pixel(58, 90), elsewhere: pixel(118, 90), before, after: readState() };
    });

    expectColor(result.line, VERMILLION);
    expectColor(result.elsewhere, shown(BACKGROUND));
    expect(result.after).toEqual(result.before);
  });

  test("the line follows the game to another camera", async ({ page }) => {
    const line = await page.evaluate(() => {
      const { sdk } = game();
      sdk.visual.tag(game().square, "enemy");
      sdk.render();
      // One unit to the right: the picture moves 20 pixels to the left.
      sdk.camera = game().createCamera(1);
      sdk.render();
      return game().pixel(98, 90);
    });

    expectColor(line, VERMILLION);
  });

  test("on a see-through canvas the line is as solid as elsewhere", async ({ page }) => {
    await openGame(page, "?alpha");
    const pixels = await page.evaluate(() => {
      const { sdk, pixel, scene, renderer } = game();
      scene.background = null;
      renderer.setClearColor(0x000000, 0);
      sdk.visual.tag(game().addSquare(), "enemy");
      sdk.updateConfig({ visual: { highContrastOutline: true } });
      sdk.render();
      return {
        line: pixel(118, 90),
        edge: pixel(116, 90),
        far: pixel(20, 20),
      };
    });

    expect(pixels.line).toEqual([213, 94, 0, 255]);
    expect(pixels.edge).toEqual([0, 0, 0, 255]);
    expect(pixels.far).toEqual([0, 0, 0, 0]);
  });

  test("untagged, hidden or removed objects have no outline", async ({ page }) => {
    const line = (change: () => void): Promise<Bytes> =>
      page.evaluate(change).then(async () => (await leftEdge(page)).line!);

    expectColor(
      await line(() => {
        game().sdk.visual.tag(game().square, "enemy");
      }),
      VERMILLION
    );
    // Tagged again, it changes role.
    expectColor(
      await line(() => {
        game().sdk.visual.tag(game().square, "goal");
      }),
      SKY_BLUE
    );
    expectColor(
      await line(() => {
        game().square.visible = false;
      }),
      shown(BACKGROUND)
    );
    expectColor(
      await line(() => {
        game().square.visible = true;
        game().scene.remove(game().square);
      }),
      shown(BACKGROUND)
    );
    expectColor(
      await line(() => {
        game().scene.add(game().square);
      }),
      SKY_BLUE
    );
    expectColor(
      await line(() => {
        game().sdk.visual.untag(game().square);
      }),
      shown(BACKGROUND)
    );
  });

  test("tagging a group outlines what is inside it", async ({ page }) => {
    await page.evaluate(() => {
      const group = game().addGroup();
      game().scene.remove(game().square);
      game().addPlane({ w: 4, h: 4, parent: group });
      game().sdk.visual.tag(group, "interactive");
    });

    expectColor((await leftEdge(page)).line!, [240, 228, 66]);
  });

  test("the player's setting turns the outlines off", async ({ page }) => {
    await page.evaluate(() => {
      game().sdk.visual.tag(game().square, "enemy");
      game().sdk.updateConfig({ visual: { highContrastOutline: false } });
    });

    expectColor((await leftEdge(page)).line!, shown(BACKGROUND));
  });
});

test.describe("in the game's own EffectComposer", () => {
  test("the passes give the same picture as render()", async ({ page }) => {
    const result = await page.evaluate(() => {
      game().setBackground(0.6, 0.264, 0.299);
      game().sdk.visual.tag(game().addSquare(), "enemy");
      game().sdk.updateConfig({
        visual: { colorblindMode: "protanopia", contrast: 1.25, highContrastOutline: true },
      });
      const points: Array<[number, number]> = [
        [20, 20],
        [118, 90],
        [160, 90],
      ];
      game().sdk.render();
      const standalone = points.map(([x, y]) => game().pixel(x, y));
      game().createComposer().render();
      return { standalone, composer: points.map(([x, y]) => game().pixel(x, y)) };
    });

    result.composer.forEach((pixel, index) => {
      expectColor(pixel, result.standalone[index]!, 4);
    });
  });

  test("with the settings off, the composer's picture is the game's own", async ({ page }) => {
    const result = await page.evaluate(() => {
      game().setBackground(0.3, 0.5, 0.1);
      game().renderer.render(game().scene, game().camera);
      const own = game().pixel(160, 90);
      game().createComposer().render();
      return { own, composer: game().pixel(160, 90) };
    });

    expectColor(result.composer, result.own, 1);
  });

  test("the game's tone mapping is applied once, by the game", async ({ page }) => {
    const result = await page.evaluate(() => {
      const { renderer, THREE, sdk, pixel } = game();
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      game().setBackground(0.2, 0.4, 0.6);
      sdk.visual.tag(game().addSquare(), "enemy");
      game().createComposer({ withPasses: false }).render();
      const own = pixel(20, 20);
      sdk.updateConfig({ visual: { brightness: 0.999, highContrastOutline: true } });
      game().createComposer().render();
      return { own, superable: pixel(20, 20), line: pixel(118, 90) };
    });

    expectColor(result.superable, result.own, 1);
    // The outline colours are what the game chose, whatever the tone mapping does.
    expectColor(result.line, [213, 94, 0], 1);
  });

  test("the flash limiter sees what the player sees, also of very bright light", async ({
    page,
  }) => {
    for (const { exposure, level } of [
      { exposure: 0, level: 1 },
      { exposure: 0, level: 8 },
      { exposure: 1, level: 4 },
      { exposure: 2, level: 0.3 },
    ]) {
      const result = await page.evaluate(
        ([strength, light]) => {
          const { renderer, THREE, sdk } = game();
          if (strength > 0) {
            renderer.toneMapping = THREE.ACESFilmicToneMapping;
            renderer.toneMappingExposure = strength;
          }
          sdk.updateConfig({ visual: { antiFlashEnabled: false } });
          sdk.updateConfig({ visual: { antiFlashEnabled: true } });
          const composer = game().createComposer();
          return Array.from({ length: 150 }, (_, frame) => {
            game().clock += 16;
            const now = frame % 6 < 3 ? 0 : light;
            game().setBackground(now, now, now);
            composer.render();
            return game().pixel(160, 90)[0];
          });
        },
        [exposure, level] as const
      );

      const step = Math.round(linearToSrgb(SCREEN_RISE_SPEED * 0.016) * 255);
      expect(result.slice(0, 3)).toEqual([0, 0, 0]);
      expect(result[3], `light ${level}, exposure ${exposure}`).toBeLessThanOrEqual(step + 2);
      expect(Math.max(...result.slice(90))).toBeLessThan(Math.round(linearToSrgb(0.05) * 255));
    }
  });

  test("a pass that is not the last one says so, once", async ({ page }) => {
    await page.evaluate(() => {
      const { sdk } = game();
      sdk.updateConfig({ visual: { brightness: 0.8 } });
      const composer = game().createComposer() as { render: () => void; renderToScreen?: boolean };
      composer.renderToScreen = false;
      composer.render();
      composer.render();
    });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("last, after OutputPass");
    problems = [];
  });
});

test("applyToCanvas() gives a frame the game drew itself the same picture as render()", async ({
  page,
}) => {
  const result = await page.evaluate(() => {
    const { sdk, renderer, scene, camera, pixel } = game();
    const look = (): Bytes[] => [pixel(20, 20), pixel(118, 90), pixel(160, 90)];
    game().setBackground(0.6, 0.264, 0.299);
    sdk.visual.tag(game().addSquare(), "enemy");
    renderer.render(scene, camera);
    const own = look();
    sdk.visual.applyToCanvas();
    const off = look();
    sdk.updateConfig({
      visual: { colorblindMode: "protanopia", contrast: 1.25, highContrastOutline: true },
    });
    sdk.render();
    const rendered = look();
    renderer.render(scene, camera);
    sdk.visual.applyToCanvas();
    const applied = look();
    // Any other way to draw the frame: here, the game's own composer.
    game().createComposer({ withPasses: false }).render();
    sdk.visual.applyToCanvas();
    return { own, off, rendered, applied, composed: look() };
  });

  expect(result.off).toEqual(result.own);
  expect(result.rendered).not.toEqual(result.own);
  expect(result.applied).toEqual(result.rendered);
  result.composed.forEach((pixel, index) => {
    expectColor(pixel, result.rendered[index]!, 2);
  });
});

test("a game that works in display colours gets the same filter", async ({ page }) => {
  // Older Three.js set-ups: colour management off, no conversion on output.
  const result = await page.evaluate(() => {
    game().useDisplayColors();
    game().setBackground(0.5, 0.5, 0.5);
    game().sdk.updateConfig({ visual: { brightness: 0.5 } });
    game().sdk.render();
    const standalone = game().pixel(160, 90);
    game().createComposer().render();
    return { standalone, composer: game().pixel(160, 90) };
  });

  // 0.5 is a display value here (about 0.21 of full light): half the light is display 0.36.
  const half = Math.round(linearToSrgb(srgbToLinear(128 / 255) * 0.5) * 255);
  expectColor(result.standalone, [half, half, half]);
  expectColor(result.composer, [half, half, half]);
});

test("works on an antialiased high-density canvas, and after the game resizes it", async ({
  page,
}) => {
  await openGame(page, "?antialias&ratio=2");

  const result = await page.evaluate(() => {
    game().setBackground(0.5, 0.5, 0.5);
    game().sdk.visual.tag(game().addSquare(), "enemy");
    game().sdk.updateConfig({ visual: { highContrastOutline: true, brightness: 0.5 } });
    game().sdk.render();
    const before = { line: game().pixel(118, 90), far: game().pixel(20, 20) };
    // Half the size: the square is now pixels 60-100 across, and the line as wide as before.
    game().renderer.setSize(160, 90);
    game().sdk.render();
    return { before, after: { line: game().pixel(58, 45), far: game().pixel(10, 10) } };
  });

  const half = shown([0.25, 0.25, 0.25]);
  expectColor(result.before.line, [213, 94, 0]);
  expectColor(result.before.far, half);
  expectColor(result.after.line, [213, 94, 0]);
  expectColor(result.after.far, half);
});

test("the line is as wide when the game counts in pixels of the screen", async ({ page }) => {
  const width = await page.evaluate(() => {
    const { addSquare, renderer, readRow, sdk } = game();
    // The Three.js manual's way for dense screens: setSize() with twice as many pixels.
    renderer.setSize(640, 360, false);
    renderer.domElement.style.width = "320px";
    renderer.domElement.style.height = "180px";
    sdk.visual.tag(addSquare(), "enemy");
    sdk.updateConfig({ visual: { highContrastOutline: true } });
    sdk.render();
    return readRow(180)
      .slice(200, 240)
      .filter((red) => red === 213).length;
  });

  // The default width: 3 CSS pixels.
  expect(width).toBe(6);
});

test("a small picture that the page enlarges has a whole line with its edge", async ({ page }) => {
  const row = await page.evaluate(() => {
    const { addSquare, readRow, renderer, sdk, setBackground } = game();
    setBackground(0.5, 0.5, 0.5);
    renderer.setSize(160, 90, false);
    renderer.domElement.style.width = "1280px";
    renderer.domElement.style.height = "720px";
    sdk.visual.tag(addSquare(), "enemy");
    sdk.updateConfig({ visual: { highContrastOutline: true } });
    sdk.render();
    // The square starts at pixel 60.
    return readRow(45).slice(57, 60);
  });

  expect(row[0]).toBeGreaterThan(180);
  expect(row[1]).toBeLessThan(60);
  expect(row[2]).toBe(213);
});

test("the picture stays sharp when the pixel ratio does not divide the canvas evenly", async ({
  page,
}) => {
  await openGame(page, "?ratio=1.5");

  const rows = await page.evaluate(() => {
    const { renderer, scene, camera, sdk } = game();
    // 481.5 pixels wide: the canvas gets 481. Black and white lines as thin as they come.
    renderer.setSize(321, 180);
    game().setBackground(0, 0, 0);
    for (let index = 0; index < 160; index += 1) {
      game().addPlane({ w: 0.05, h: 9, x: -8 + index * 0.1, grey: 1 });
    }
    renderer.render(scene, camera);
    const own = game().readRow(100);
    // Next to no change: the pass runs, and every pixel has to come back where it was.
    sdk.updateConfig({ visual: { brightness: 0.999 } });
    sdk.render();
    return { own, superable: game().readRow(100) };
  });

  expect(rows.own).toHaveLength(481);
  expect(new Set(rows.own).size).toBeGreaterThan(1);
  rows.superable.forEach((value, index) => {
    expect(Math.abs(value - rows.own[index]!), `pixel ${index}`).toBeLessThanOrEqual(1);
  });
});

test("on a see-through canvas the page shows through as before", async ({ page }) => {
  await openGame(page, "?alpha");

  const pixels = await page.evaluate(() => {
    const { scene, renderer, sdk, pixel, addPlane } = game();
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
    addPlane({ w: 4, h: 4, x: -4, grey: 1, transparent: true, opacity: 0.2 });
    addPlane({ w: 4, h: 4, x: 4, grey: 1 });
    const look = (visual: object): Bytes[] => {
      sdk.updateConfig({ visual });
      sdk.render();
      return [pixel(160, 10), pixel(80, 90), pixel(240, 90)];
    };
    return {
      own: look({}),
      bright: look({ brightness: 1.5 }),
      soft: look({ brightness: 1, contrast: 0.5 }),
      steady: look({ contrast: 1, antiFlashEnabled: true }),
    };
  });

  // Nothing there stays nothing; white at a fifth stays white at a fifth.
  expect(pixels.own[0]).toEqual([0, 0, 0, 0]);
  expect(pixels.own[1]).toEqual([51, 51, 51, 51]);
  expect(pixels.bright).toEqual(pixels.own);
  expect(pixels.steady).toEqual(pixels.own);
  expect(pixels.soft[0]).toEqual([0, 0, 0, 0]);
  // The colour of a solid object, at a fifth.
  const solid = pixels.soft[2]![0];
  expect(solid).toBeLessThan(230);
  const fifth = Math.round(solid / 5);
  expectColor(pixels.soft[1]!.slice(0, 3) as Bytes, [fifth, fifth, fifth], 1);
  expect(pixels.soft[1]!.at(-1)).toBe(51);
});

test("a context without alpha that the game created keeps the game's picture, and says why", async ({
  page,
}) => {
  await openGame(page, "?opaque");

  const pixels = await page.evaluate(() => {
    const { sdk, pixel } = game();
    game().setBackground(0.5, 0.5, 0.5);
    sdk.updateConfig({ visual: { brightness: 0.5 } });
    sdk.render();
    sdk.render();
    const standalone = pixel(160, 90);
    game().createComposer().render();
    return { standalone, composer: pixel(160, 90) };
  });

  expectColor(pixels.standalone, shown([0.5, 0.5, 0.5]));
  expectColor(pixels.composer, shown([0.25, 0.25, 0.25]));
  const warnings = problems.filter((text) => text.includes("alpha: false"));
  expect(warnings).toHaveLength(1);
  problems = problems.filter((text) => !warnings.includes(text));
});

test("reduced motion follows the player's setting and the system's", async ({ page }) => {
  const read = (): Promise<boolean> => page.evaluate(() => game().sdk.visual.shouldReduceMotion());

  expect(await read()).toBe(false);

  // The browser tells the page at its next frame.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(read).toBe(true);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect.poll(read).toBe(false);

  // What the player chooses in the game counts more.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(read).toBe(true);
  await page.evaluate(() => {
    game().sdk.updateConfig({ visual: { reduceMotion: false } });
  });
  expect(await read()).toBe(false);
});
