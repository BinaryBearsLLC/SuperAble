import { Group, Object3D, OrthographicCamera, PerspectiveCamera } from "three";
import type { Scene, WebGLRenderer } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEY } from "../../src/core/defaults.js";
import { cueDirection } from "../../src/pace-audio/direction.js";
import { SuperAble } from "../../src/index.js";
import type { AudioCueOptions } from "../../src/index.js";

let sdk: SuperAble | undefined;

function createSdk(camera = new PerspectiveCamera()): SuperAble {
  camera.updateMatrixWorld();
  sdk = new SuperAble({ renderer: {} as WebGLRenderer, scene: {} as Scene, camera });
  return sdk;
}

const beep: AudioCueOptions = { label: "Beep", position: { x: 5, y: 0, z: 0 }, category: "danger" };

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  sdk?.dispose();
  sdk = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("pace", () => {
  it("scales the frame delta by game speed", () => {
    const a11y = createSdk();
    expect(a11y.pace.getDelta(0.016)).toBeCloseTo(0.016);

    expect(a11y.pace.getSpeed()).toBe(1);
    a11y.updateConfig({ paceAudio: { gameSpeed: 0.5 } });

    expect(a11y.pace.getSpeed()).toBe(0.5);
    expect(a11y.pace.getDelta(0.016)).toBeCloseTo(0.008);
    expect(a11y.pace.getDelta(-1)).toBe(0);
    expect(a11y.pace.getDelta(Number.NaN)).toBe(0);
  });

  it("returns 0 while paused and toggles the pause", () => {
    const a11y = createSdk();
    const listener = vi.fn();
    a11y.subscribe(listener);

    expect(a11y.pace.togglePause()).toBe(true);
    expect(a11y.pace.isPaused()).toBe(true);
    expect(a11y.pace.getDelta(0.016)).toBe(0);
    expect(a11y.pace.getSpeed()).toBe(0);
    expect(listener).toHaveBeenCalledOnce();

    expect(a11y.pace.togglePause()).toBe(false);
    expect(a11y.pace.getDelta(0.016)).toBeCloseTo(0.016);
  });

  it("setPaused follows the game's own pause, and tells listeners only when it changes", () => {
    const a11y = createSdk();
    const listener = vi.fn();
    a11y.subscribe(listener);

    a11y.pace.setPaused(true);
    a11y.pace.setPaused(true);
    expect(a11y.pace.isPaused()).toBe(true);

    a11y.pace.setPaused(false);
    expect(a11y.pace.isPaused()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("never starts paused after a reload", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ paceAudio: { paused: true, gameSpeed: 0.5 } })
    );

    const a11y = createSdk();

    expect(a11y.pace.isPaused()).toBe(false);
    expect(a11y.getConfig().paceAudio.gameSpeed).toBe(0.5);
  });
});

describe("audio gains", () => {
  it("combines the master volume with each channel", () => {
    const a11y = createSdk();
    a11y.updateConfig({
      paceAudio: { masterVolume: 0.5, sfxVolume: 0.8, musicVolume: 0.2, voiceVolume: 0.6 },
    });

    expect(a11y.audio.getGain("master")).toBeCloseTo(0.5);
    expect(a11y.audio.getGain("sfx")).toBeCloseTo(0.4);
    expect(a11y.audio.getGain("music")).toBeCloseTo(0.1);
    expect(a11y.audio.getGain("voice")).toBeCloseTo(0.3);
  });

  it("keeps the voice volume in range, and full for settings saved before it existed", () => {
    const saved = createSdk();
    saved.updateConfig({ paceAudio: { voiceVolume: 7 } });
    expect(saved.getConfig().paceAudio.voiceVolume).toBe(1);
    saved.updateConfig({ paceAudio: { voiceVolume: -1 } });
    expect(saved.getConfig().paceAudio.voiceVolume).toBe(0);
    saved.dispose();

    const old = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as {
      paceAudio: Record<string, unknown>;
    };
    delete old.paceAudio.voiceVolume;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(old));

    const a11y = createSdk();
    expect(a11y.getConfig().paceAudio.voiceVolume).toBe(1);
    expect(a11y.audio.getGain("voice")).toBe(1);
  });
});

describe("cue direction", () => {
  it("is relative to where the camera looks", () => {
    const camera = new PerspectiveCamera();
    camera.updateMatrixWorld();
    expect(cueDirection(camera, { x: 0, y: 0, z: -5 })?.word).toBe("ahead");
    expect(cueDirection(camera, { x: 5, y: 0, z: 0 })?.word).toBe("right");
    expect(cueDirection(camera, { x: -5, y: 0, z: 0 })?.word).toBe("left");
    expect(cueDirection(camera, { x: 0, y: 0, z: 5 })?.word).toBe("behind");

    // Turned 90° to the left: what was on the left is now ahead.
    camera.rotation.y = Math.PI / 2;
    camera.updateMatrixWorld();
    expect(cueDirection(camera, { x: -5, y: 0, z: 0 })?.word).toBe("ahead");
    expect(cueDirection(camera, { x: 0, y: 0, z: -5 })?.word).toBe("right");
  });

  it("height does not count: behind stays behind while the player looks at the floor", () => {
    const camera = new PerspectiveCamera();
    camera.position.set(2, 1.7, 3);
    for (const pitch of [-80, -60, -45, -20, 0, 20, 45, 60, 80]) {
      camera.rotation.x = (pitch * Math.PI) / 180;
      camera.updateMatrixWorld();
      expect(cueDirection(camera, { x: 2, y: 0, z: 4 })?.word, `${pitch}°`).toBe("behind");
      expect(cueDirection(camera, { x: 2, y: 0, z: 2 })?.word, `${pitch}°`).toBe("ahead");
      expect(cueDirection(camera, { x: 3, y: 0, z: 3 })?.angle).toBeCloseTo(Math.PI / 2);
    }
  });

  it("a plane that banks or flies upside down has no ground: the view counts", () => {
    const camera = new PerspectiveCamera();
    camera.rotation.z = Math.PI / 3;
    camera.updateMatrixWorld();
    // Up the wing: on the right of the screen.
    expect(cueDirection(camera, { x: 5, y: 8.66, z: 0 })?.angle).toBeCloseTo(Math.PI / 2);

    // Half a loop: the nose points where the tail was.
    camera.rotation.set((170 * Math.PI) / 180, 0, 0);
    camera.updateMatrixWorld();
    expect(cueDirection(camera, { x: 0, y: 0, z: 5 })?.word).toBe("ahead");
    expect(cueDirection(camera, { x: 0, y: 0, z: -5 })?.word).toBe("behind");
  });

  it("is unknown without a view matrix or for a sound on the camera", () => {
    expect(cueDirection({}, { x: 1, y: 0, z: 0 })).toBeNull();
    expect(cueDirection(new PerspectiveCamera(), { x: 0, y: 3, z: 0 })).toBeNull();
  });
});

describe("cue direction from the player's character", () => {
  const cameraAt = (x: number, y: number, z: number): PerspectiveCamera => {
    const camera = new PerspectiveCamera();
    camera.position.set(x, y, z);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    return camera;
  };
  const character = { x: 0, y: 0, z: 0 };

  it("a camera behind and above the character: ahead is away from the camera", () => {
    const camera = cameraAt(0, 8, 8);

    expect(cueDirection(camera, { x: 0, y: 0, z: -3 }, character)?.word).toBe("ahead");
    // Between the character and the camera: the camera alone would call it ahead.
    expect(cueDirection(camera, { x: 0, y: 0, z: 3 })?.word).toBe("ahead");
    expect(cueDirection(camera, { x: 0, y: 0, z: 3 }, character)?.word).toBe("behind");
    expect(cueDirection(camera, { x: -3, y: 0, z: 0 }, character)?.word).toBe("left");
    // Height does not count: a bird above the character's right shoulder is on the right.
    expect(cueDirection(camera, { x: 3, y: 9, z: 0 }, character)?.word).toBe("right");
  });

  it("a camera straight above: ahead is up the screen", () => {
    const camera = new PerspectiveCamera();
    camera.position.set(0, 20, 0);
    camera.rotation.set(-Math.PI / 2, 0, 0);
    camera.updateMatrixWorld();

    expect(cueDirection(camera, { x: 0, y: 0, z: -3 }, character)?.word).toBe("ahead");
    expect(cueDirection(camera, { x: 0, y: 0, z: 3 }, character)?.word).toBe("behind");
    expect(cueDirection(camera, { x: 3, y: 0, z: 0 }, character)?.angle).toBeCloseTo(Math.PI / 2);
  });

  it.each([0, 8])("north up the screen, with the camera %i behind", (behind) => {
    const camera = new PerspectiveCamera();
    camera.up.set(0, 0, -1);
    camera.position.set(0, 20, behind);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const angle = (x: number, y: number, z: number): number =>
      Math.round(((cueDirection(camera, { x, y, z }, character)?.angle ?? NaN) * 180) / Math.PI);

    expect(angle(0, 0, -5)).toBe(0);
    expect(Math.abs(angle(0, 1, 5))).toBe(180);
    expect(angle(5, -1, 0)).toBe(90);
    expect(angle(-5, 0, 0)).toBe(-90);
    expect(angle(1, 0, -5)).toBe(11);
  });

  it.each([
    ["only the camera, looking down", 3, undefined],
    ["the character too, camera level", 0, { x: 0, y: 0, z: 1 }],
    ["the character too, camera looking up", -2, { x: 0, y: 0, z: 1 }],
  ])("a world where z is up, says %s", (_, height, up) => {
    const camera = new PerspectiveCamera();
    camera.up.set(0, 0, 1);
    // Behind the character, who walks along -y.
    camera.position.set(0, 8, height);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    expect(cueDirection(camera, { x: 0, y: -5, z: 0 }, character, up)?.word).toBe("ahead");
    expect(cueDirection(camera, { x: 0, y: 5, z: 0 }, character, up)?.word).toBe("behind");
    expect(cueDirection(camera, { x: -5, y: 0, z: 1 }, character, up)?.word).toBe("right");
  });

  it.each([0, -8])("a map with +z up the screen, with the camera at z %i", (z) => {
    const camera = new PerspectiveCamera();
    camera.up.set(0, 0, 1);
    camera.position.set(0, 20, z);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const word = (place: number, height: number): string | undefined =>
      cueDirection(camera, { x: 0, y: height, z: place }, character)?.word;

    // Whatever the height: characters often have their origin at their feet.
    expect([-1, 0, 6].map((height) => word(5, height))).toEqual(["ahead", "ahead", "ahead"]);
    expect([-1, 0, 6].map((height) => word(-5, height))).toEqual(["behind", "behind", "behind"]);
  });

  it("a 2D game in the xy plane: ahead is up the screen", () => {
    const camera = new OrthographicCamera(-8, 8, 5, -5);
    camera.position.z = 10;
    camera.updateMatrixWorld();

    expect(cueDirection(camera, { x: 0, y: 4, z: 0 }, character)?.word).toBe("ahead");
    expect(cueDirection(camera, { x: 0, y: -4, z: 0 }, character)?.word).toBe("behind");
    expect(cueDirection(camera, { x: 1, y: 5, z: 0.1 }, character)?.word).toBe("ahead");
    expect(cueDirection(camera, { x: 4, y: 0, z: 0 }, character)?.angle).toBeCloseTo(Math.PI / 2);
    // Sprites on other layers (drawn in front or behind), also from the middle of the screen.
    expect(cueDirection(camera, { x: 0, y: 4, z: 0.5 }, character)?.word).toBe("ahead");
    expect(cueDirection(camera, { x: 0, y: -4, z: -3 }, character)?.word).toBe("behind");
    expect(cueDirection(camera, { x: 0, y: -4, z: 0 })?.word).toBe("behind");
  });

  it("a 2D game drawn with a perspective camera", () => {
    const camera = new PerspectiveCamera();
    camera.position.z = 20;
    camera.updateMatrixWorld();
    const ship = { x: 0, y: -6, z: 0 };
    const word = (x: number, y: number, z = 0, up?: { x: number; y: number; z: number }) =>
      cueDirection(camera, { x, y, z }, ship, up)?.word;

    expect([word(0, 4), word(0.5, 4), word(-0.5, 4)]).toEqual(["ahead", "ahead", "ahead"]);
    expect([word(0, -9), word(4, -6), word(-4, -6)]).toEqual(["behind", "right", "left"]);

    // The camera follows with a delay, or shakes.
    for (const [yaw, pitch] of [
      [0.01, 0],
      [-0.3, 0.1],
      [0.1, -0.2],
    ] as const) {
      camera.rotation.set(pitch, yaw, 0);
      camera.updateMatrixWorld();
      expect([word(0.5, 4), word(0, -9), word(4, -6)]).toEqual(["ahead", "behind", "right"]);
    }

    // It rolls with the ship, or with a room that turns: what is up on the screen is ahead.
    const seen = (roll: number, x: number, y: number): string | undefined => {
      camera.rotation.set(0, 0, (roll * Math.PI) / 180);
      camera.updateMatrixWorld();
      return word(x, y);
    };
    expect([0, 70, 90, 120, 180, 270].map((roll) => seen(roll, 6, ship.y))).toEqual([
      "right",
      "behind",
      "behind",
      "behind",
      "left",
      "ahead",
    ]);
    camera.rotation.set(0, 0, 0);
    camera.updateMatrixWorld();

    // Things at other depths: the character says that the ground is the plane of the screen.
    const up = { x: 0, y: 0, z: 1 };
    expect([word(0.5, 4, -2, up), word(0, -9, 3, up), word(4, -5, 1, up)]).toEqual([
      "ahead",
      "behind",
      "right",
    ]);
  });

  it("a level camera behind the character: height still does not count", () => {
    const camera = cameraAt(0, 0, 10);
    for (const z of [-1, -0.1, 0.1, 1]) {
      expect(cueDirection(camera, { x: 2, y: 4, z }, character)?.word).toBe("right");
      expect(cueDirection(camera, { x: -2, y: -4, z }, character)?.word).toBe("left");
    }
  });

  it("a 3D game: the angle turns with the camera, also for things in one row of a grid", () => {
    const character = { x: 0, y: 0, z: 0 };
    const camera = new PerspectiveCamera();
    const angleTo = (x: number, y: number): number => {
      const angle = cueDirection(camera, { x, y, z: 0 }, character)?.angle ?? NaN;
      return Math.round((angle * 180) / Math.PI);
    };
    for (const pitch of [0, -10]) {
      for (const yaw of [-60, -44, -20, -10, 0, 10, 20, 30, 44, 46, 90]) {
        camera.rotation.set((pitch * Math.PI) / 180, (yaw * Math.PI) / 180, 0, "YXZ");
        camera.updateMatrixWorld();
        expect(angleTo(4, 0), `yaw ${yaw}, pitch ${pitch}`).toBe(90 + yaw);
        if (Math.abs(yaw) >= 20) {
          // Up on a balcony, or down some stairs.
          expect(angleTo(3, 4), `higher, yaw ${yaw}, pitch ${pitch}`).toBe(90 + yaw);
          expect(angleTo(3, -4), `lower, yaw ${yaw}, pitch ${pitch}`).toBe(90 + yaw);
        }
      }
    }
  });

  it("follows a11y.listener wherever it stands in the scene", () => {
    const a11y = createSdk(cameraAt(0, 8, 8));
    a11y.togglePreset("noAudio");
    a11y.audio.emitCue({ ...beep, position: { x: 3, y: 0, z: 0 } });
    const player = new Object3D();
    const level = new Group().add(player);
    level.position.x = 10;
    level.updateMatrixWorld();

    a11y.listener = player;
    expect(a11y.audio.getCues()[0]?.direction?.word).toBe("left");

    a11y.listener = null;
    expect(a11y.audio.getCues()[0]?.direction?.word).toBe("ahead");
  });
});

describe("audio cues", () => {
  it("a sound without a place has a caption and no marker", () => {
    const a11y = createSdk();
    a11y.togglePreset("noAudio");

    a11y.audio.emitCue({ label: "Sad music", category: "environment" });

    expect(a11y.audio.getCues()).toMatchObject([
      { label: "Sad music", position: null, direction: null, caption: true, radar: false },
    ]);
  });

  it("follows the object that makes the sound", () => {
    const a11y = createSdk();
    a11y.togglePreset("noAudio");
    const enemy = new Object3D();
    enemy.position.x = 5;

    // Reported before the enemy was ever drawn: its place counts all the same.
    a11y.audio.emitCue({ label: "Growl", source: enemy, category: "danger" });
    expect(a11y.audio.getCues()[0]?.direction?.word).toBe("right");

    enemy.position.x = -5;
    enemy.updateMatrixWorld();
    expect(a11y.audio.getCues()[0]).toMatchObject({
      position: { x: -5, y: 0, z: 0 },
      direction: { word: "left" },
    });
  });

  it("the same sound from two sources: two markers, one line of text", () => {
    const a11y = createSdk();
    a11y.togglePreset("noAudio");
    const [one, two] = [new Object3D(), new Object3D()];
    one.position.x = -5;
    two.position.x = 5;

    a11y.audio.emitCue({ label: "Footsteps", source: one, category: "danger" });
    a11y.audio.emitCue({ label: "Footsteps", source: two, category: "danger" });
    const before = a11y.audio.getCues();
    a11y.audio.emitCue({ label: "Footsteps", source: one, category: "danger" });

    const cues = a11y.audio.getCues();
    expect(cues.map((cue) => cue.direction?.word)).toEqual(["left", "right"]);
    expect(cues.map((cue) => cue.radar)).toEqual([true, true]);
    // One line for each direction: danger on the right is not hidden by danger on the left.
    expect(cues.map((cue) => cue.caption)).toEqual([true, true]);
    // A repeated sound keeps its place and its id: what the game draws does not jump.
    expect(cues.map((cue) => cue.id)).toEqual(before.map((cue) => cue.id));
  });

  it("the same words from the same direction are one line, which does not flicker", () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const a11y = createSdk();
    a11y.togglePreset("noAudio");
    const [one, two] = [new Object3D(), new Object3D()];
    one.position.set(0, 0, -5);
    two.position.set(1, 0, -5);
    const growl = (source: Object3D): void =>
      a11y.audio.emitCue({ label: "Growl", source, category: "danger" });
    const lines = (): boolean[] => a11y.audio.getCues().map((cue) => cue.caption);
    const goTo = (x: number): void => {
      one.position.x = x;
      one.updateMatrixWorld();
    };

    growl(one);
    growl(two);
    expect(lines()).toEqual([true, false]);

    // The first one leaves to the left and comes back at once, again and again.
    goTo(-9);
    expect(lines()).toEqual([true, true]);
    for (let turn = 0; turn < 4; turn += 1) {
      vi.advanceTimersByTime(100);
      goTo(turn % 2 ? -9 : 0);
      expect(lines()).toEqual([true, true]);
    }
    goTo(0);
    vi.advanceTimersByTime(1000);
    expect(lines()).toEqual([true, false]);
  });

  it("the word and the lines stay while the player aims at the border between two words", () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const camera = new PerspectiveCamera();
    const a11y = createSdk(camera);
    a11y.togglePreset("noAudio");
    const at = (degrees: number): { x: number; y: number; z: number } => {
      const angle = (degrees * Math.PI) / 180;
      return { x: 5 * Math.sin(angle), y: 0, z: -5 * Math.cos(angle) };
    };
    const look = (degrees: number): string[] => {
      camera.rotation.y = (-degrees * Math.PI) / 180;
      camera.updateMatrixWorld();
      return a11y.audio
        .getCues()
        .map(({ direction, caption }) => `${direction?.word}${caption ? "" : ", no line"}`);
    };
    for (const [source, degrees] of [
      ["one", 0],
      ["two", 30],
      ["three", 150],
    ] as const) {
      const position = at(degrees);
      a11y.audio.emitCue({
        label: "Growl",
        source,
        position,
        category: "danger",
        durationMs: 60_000,
      });
    }

    const first = look(0);
    for (let ms = 0; ms < 8000; ms += 50) {
      vi.advanceTimersByTime(50);
      expect(look(3 * Math.sin(ms / 130))).toEqual(first);
    }
    // Turning for real changes the words, at the same place on the way back or 10 degrees later.
    expect(look(-20)).toEqual(["ahead", "right", "behind"]);
    expect(look(0)[1]).toBe("right");
    expect(look(20)[1]).toContain("ahead");
    expect(look(-4)[1]).toContain("ahead");
  });

  it("a line stays with the cue that has it when others come to say the same", () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const a11y = createSdk();
    a11y.togglePreset("noAudio");
    const enemies = [new Object3D(), new Object3D(), new Object3D()];
    const put = (...places: number[]): boolean[] => {
      enemies.forEach((enemy, index) => {
        enemy.position.set(places[index]!, 0, -5);
        enemy.updateMatrixWorld();
      });
      return a11y.audio.getCues().map((cue) => cue.caption);
    };
    for (const source of enemies) {
      a11y.audio.emitCue({ label: "Growl", source, category: "danger", durationMs: 60_000 });
    }

    expect(put(0, 20, 20)).toEqual([true, true, false]);
    vi.advanceTimersByTime(500);
    // The first one comes to the right too: its own line is short of a second, then it goes.
    expect(put(20, 20, 20)).toEqual([true, true, false]);
    vi.advanceTimersByTime(600);
    expect(put(20, 20, 20)).toEqual([true, false, false]);
    // The third one goes ahead, then the second one: the line is still the third one's, so the
    // game does not have to draw it again.
    expect(put(20, 20, 0)).toEqual([true, false, true]);
    vi.advanceTimersByTime(1500);
    expect(put(20, 0, 0)).toEqual([true, false, true]);
  });

  it("without a Three.js object, an id tells the sources apart", () => {
    const a11y = createSdk();
    a11y.togglePreset("noAudio");
    const steps = (source: string, x: number): void => {
      const position = { x, y: 0, z: -5 };
      a11y.audio.emitCue({ label: "Footsteps", source, position, category: "danger" });
    };

    steps("bot-1", 0);
    steps("bot-2", 1);
    steps("bot-1", 20);

    expect(a11y.audio.getCues().map((cue) => cue.position?.x)).toEqual([20, 1]);
  });

  it("without a source, sounds from clearly different directions stay apart", () => {
    const a11y = createSdk();
    a11y.togglePreset("noAudio");
    const chirp = (x: number, z: number): void => {
      a11y.audio.emitCue({ label: "Chirp", position: { x, y: 0, z }, category: "danger" });
    };

    chirp(10, -5);
    chirp(-10, -5);
    chirp(0.5, 20);
    // Nearly the same way as the third one, on the other side of "behind": it moved.
    chirp(-0.5, 20);

    expect(a11y.audio.getCues().map((cue) => cue.position?.x)).toEqual([10, -10, -0.5]);
  });

  it("clearCues forgets what is on screen", () => {
    const a11y = createSdk();
    a11y.togglePreset("noAudio");
    a11y.audio.emitCue(beep);

    a11y.audio.clearCues();

    expect(a11y.audio.getCues()).toEqual([]);
  });

  it("clearCues with a source forgets only what that one announced", () => {
    const a11y = createSdk();
    a11y.togglePreset("noAudio");
    const [drone, other] = [new Object3D(), new Object3D()];
    for (const source of [drone, other]) {
      a11y.audio.emitCue({ label: "Drone aims", source, category: "danger" });
      a11y.audio.emitCue({ label: "Drone hums", source, category: "danger" });
    }

    a11y.audio.clearCues(drone);

    expect(a11y.audio.getCues()).toHaveLength(2);
    // The line of text is still there: the other drone aims too.
    expect(a11y.audio.getCues().every((cue) => cue.caption)).toBe(true);
  });

  it("says once what is wrong with a cue, also while captions are off", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const a11y = createSdk();

    a11y.audio.emitCue({ ...beep, category: "loud" as never });
    a11y.audio.emitCue({ ...beep, category: "loud" as never });
    a11y.audio.emitCue({ category: "danger" } as never);

    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0]?.[0])).toContain("danger, interaction, environment, dialogue");
  });

  it("are ignored until the player turns captions or the radar on", () => {
    const a11y = createSdk();

    a11y.audio.emitCue(beep);
    a11y.updateConfig({ paceAudio: { captionsEnabled: true } });

    expect(a11y.audio.getCues()).toEqual([]);
  });

  it("come back as data: text, direction and what the player wants shown", () => {
    const a11y = createSdk();
    a11y.updateConfig({ paceAudio: { soundRadarEnabled: true } });

    a11y.audio.emitCue({ ...beep, label: "  Beep " });

    const [cue] = a11y.audio.getCues();
    expect(cue).toMatchObject({
      label: "Beep",
      speaker: undefined,
      category: "danger",
      position: { x: 5, y: 0, z: 0 },
      caption: false,
      radar: true,
      durationMs: 4000,
    });
    expect(cue?.direction?.word).toBe("right");
    expect(cue?.direction?.angle).toBeCloseTo(Math.PI / 2);
    expect(Object.isFrozen(cue)).toBe(true);
  });

  it("follows the camera: the direction is computed when the game asks", () => {
    const camera = new PerspectiveCamera();
    const a11y = createSdk(camera);
    a11y.togglePreset("noAudio");
    a11y.audio.emitCue(beep);

    camera.rotation.y = -Math.PI / 2; // turn right, towards the sound
    camera.updateMatrixWorld();

    expect(a11y.audio.getCues()[0]?.direction?.word).toBe("ahead");
  });

  it("keeps the speaker, restarts a repeated sound and drops invalid cues", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const a11y = createSdk();
    a11y.updateConfig({ paceAudio: { captionsEnabled: true } });

    a11y.audio.emitCue({ ...beep, category: "dialogue", label: "Get down!", speaker: " Mara " });
    a11y.audio.emitCue({ ...beep, category: "dialogue", label: "Get down!", speaker: "Ivo" });
    a11y.audio.emitCue(beep);
    a11y.audio.emitCue(beep);
    a11y.audio.emitCue({ ...beep, label: "  " });
    a11y.audio.emitCue({ ...beep, position: { x: Number.NaN, y: 0, z: 0 } });
    a11y.audio.emitCue({ ...beep, category: "loud" as never });

    const cues = a11y.audio.getCues();
    expect(cues.map((cue) => [cue.speaker, cue.label])).toEqual([
      ["Mara", "Get down!"],
      ["Ivo", "Get down!"],
      [undefined, "Beep"],
    ]);
    expect(new Set(cues.map((cue) => cue.id)).size).toBe(3);
  });

  it("copies the position, so the game can reuse its own object", () => {
    const a11y = createSdk();
    a11y.togglePreset("noAudio");
    const position = { x: 5, y: 0, z: 0 };

    a11y.audio.emitCue({ ...beep, position });
    position.x = -5;

    expect(a11y.audio.getCues()[0]?.position?.x).toBe(5);
  });

  it("lasts its own duration, and its time stops while the game is paused", () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const a11y = createSdk();
    a11y.togglePreset("noAudio");
    const labels = (): string[] => a11y.audio.getCues().map((cue) => cue.label);

    a11y.audio.emitCue({ ...beep, durationMs: 8000 });
    a11y.audio.emitCue({ ...beep, label: "Click", durationMs: Number.NaN });
    vi.advanceTimersByTime(4500);
    expect(labels()).toEqual(["Beep"]); // "Click" fell back to the 4 s default
    expect(a11y.audio.getCues()[0]?.ageMs).toBe(4500);

    a11y.pace.togglePause();
    vi.advanceTimersByTime(10000);
    expect(labels()).toEqual(["Beep"]);

    a11y.pace.togglePause();
    vi.advanceTimersByTime(3500);
    expect(labels()).toEqual([]);
  });

  it("are forgotten as soon as the player turns both captions and the radar off", () => {
    const a11y = createSdk();
    a11y.togglePreset("noAudio");
    a11y.audio.emitCue(beep);

    a11y.updateConfig({ paceAudio: { soundRadarEnabled: false } });
    expect(a11y.audio.getCues()[0]).toMatchObject({ caption: true, radar: false });

    a11y.updateConfig({ paceAudio: { captionsEnabled: false } });
    a11y.updateConfig({ paceAudio: { captionsEnabled: true } });
    expect(a11y.audio.getCues()).toEqual([]);
  });
});
