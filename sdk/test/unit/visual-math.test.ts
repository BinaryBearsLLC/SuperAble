import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  getColorMatrix,
  getEdgeColor,
  gradeColor,
  IDENTITY,
  linearToSrgb,
  luminance,
  parseColor,
  simulate,
  srgbToLinear,
  toHex,
  toLinear,
  transform,
} from "../../src/visual/color.js";
import type { Rgb } from "../../src/visual/color.js";
import {
  FLASH_BUDGET,
  FLASH_COST,
  FLASH_REFILL,
  LONGEST_FRAME,
  limitFlash,
  RISE_SPEED,
} from "../../src/visual/flash.js";
import type { FlashState } from "../../src/visual/flash.js";

/** Milestone 4: the maths behind the visual pass (the shaders do the same on the GPU). */

const distance = (a: Rgb, b: Rgb): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe("colour filter for colour vision", () => {
  it("does nothing when no filter is chosen", () => {
    expect(getColorMatrix("none")).toEqual(IDENTITY);
  });

  it.each(["protanopia", "deuteranopia", "tritanopia"] as const)(
    "%s: leaves white, black and greys alone",
    (mode) => {
      const matrix = getColorMatrix(mode);
      for (const grey of [0, 0.2, 0.5, 1]) {
        const out = transform(matrix, [grey, grey, grey]);
        out.forEach((channel) => expect(channel).toBeCloseTo(grey, 4));
      }
    }
  );

  // Pairs that look the same with the deficiency, and plainly different without it.
  it.each([
    ["protanopia", [0.1, 0.336, 0.301], [0.6, 0.264, 0.299]],
    ["deuteranopia", [0.6, 0.195, 0.308], [0.1, 0.405, 0.292]],
    ["tritanopia", [0.381, 0.236, 0.55], [0.319, 0.364, 0.05]],
  ] as const)("%s: colours the player confuses are pulled apart", (mode, a, b) => {
    // The pair really is a confusing one: far apart for most people, close for this player.
    expect(distance(a, b)).toBeGreaterThan(0.5);
    expect(distance(simulate(mode, a), simulate(mode, b))).toBeLessThan(0.1);

    const matrix = getColorMatrix(mode);
    const after = distance(
      simulate(mode, transform(matrix, a)),
      simulate(mode, transform(matrix, b))
    );

    expect(after).toBeGreaterThan(0.35);
  });
});

describe("brightness and contrast", () => {
  const plain = { matrix: IDENTITY, brightness: 1, contrast: 1 };
  const grey: Rgb = [0.2, 0.2, 0.2];

  it("changes nothing at 1", () => {
    gradeColor([0.3, 0.6, 0.9], plain).forEach((channel, index) =>
      expect(channel).toBeCloseTo([0.3, 0.6, 0.9][index] ?? 0, 6)
    );
  });

  it("darker dims everything, white too", () => {
    expect(gradeColor([1, 1, 1], { ...plain, brightness: 0.5 })[0]).toBeCloseTo(0.5, 6);
    expect(gradeColor(grey, { ...plain, brightness: 0.5 })[0]).toBeCloseTo(0.1, 6);
  });

  it("brighter lifts the dark areas and keeps white white", () => {
    expect(gradeColor([1, 1, 1], { ...plain, brightness: 1.5 })[0]).toBeCloseTo(1, 6);
    expect(gradeColor([0.05, 0.05, 0.05], { ...plain, brightness: 1.5 })[0]).toBeGreaterThan(0.12);
    expect(gradeColor([0, 0, 0], { ...plain, brightness: 1.5 })[0]).toBe(0);
  });

  it("more contrast pushes light and dark apart, around middle grey", () => {
    const more = { ...plain, contrast: 1.5 };
    const middle = srgbToLinear(0.5);
    expect(gradeColor([middle, middle, middle], more)[0]).toBeCloseTo(middle, 6);
    expect(gradeColor([0.6, 0.6, 0.6], more)[0]).toBeGreaterThan(0.6);
    expect(gradeColor([0.05, 0.05, 0.05], more)[0]).toBeLessThan(0.05);
    // Black and white stay, and dark places keep their detail: no two of them become the same.
    expect(gradeColor([0, 0, 0], more)[0]).toBeCloseTo(0, 6);
    expect(gradeColor([1, 1, 1], more)[0]).toBeCloseTo(1, 6);
    const night = [0.001, 0.003, 0.006].map((value) => gradeColor([value, value, value], more)[0]);
    expect(night[0]).toBeGreaterThan(0);
    expect(night[1]).toBeGreaterThan(night[0]! * 1.5);
    expect(night[2]).toBeGreaterThan(night[1]! * 1.5);
  });

  it("less contrast pulls them together", () => {
    const less = { ...plain, contrast: 0.5 };
    expect(gradeColor([1, 1, 1], less)[0]).toBeLessThan(1);
    expect(gradeColor([0, 0, 0], less)[0]).toBeGreaterThan(0);
  });
});

describe("colours given by the game", () => {
  it("reads hex text and numbers", () => {
    expect(parseColor("#ff8000")).toEqual([1, 128 / 255, 0]);
    expect(parseColor("FF8000")).toEqual([1, 128 / 255, 0]);
    expect(parseColor("#f80")).toEqual([1, 136 / 255, 0]);
    expect(parseColor(0x0000ff)).toEqual([0, 0, 1]);
  });

  it("refuses anything else", () => {
    for (const bad of ["red", "#12345", "", -1, 0x1000000, 1.5, null, undefined, {}]) {
      expect(parseColor(bad)).toBeNull();
    }
  });

  it("writes colours back as hex", () => {
    expect(toHex([1, 128 / 255, 0])).toBe("#ff8000");
    expect(toHex([2, -1, 0.5])).toBe("#ff0080");
  });

  it("converts between sRGB and linear light both ways", () => {
    for (const value of [0, 0.02, 0.2, 0.5, 1]) {
      expect(linearToSrgb(srgbToLinear(value))).toBeCloseTo(value, 6);
    }
    expect(srgbToLinear(0.5)).toBeCloseTo(0.214, 3);
  });

  it("every outline colour gets an edge it stands out from", () => {
    for (const hex of ["#000000", "#ffffff", "#0000ff", "#ff0000", "#777777", "#f0e442"]) {
      const color = parseColor(hex)!;
      const edge = getEdgeColor(color);
      const ratio = contrastRatio(luminance(toLinear(color)), luminance(toLinear(edge)));
      expect(ratio, hex).toBeGreaterThanOrEqual(4.5);
    }
    expect(getEdgeColor(parseColor("#f0e442")!)).toEqual([0, 0, 0]);
    expect(getEdgeColor(parseColor("#0000ff")!)).toEqual([1, 1, 1]);
  });
});

describe("flash limiter", () => {
  const FRAME = 1 / 60;

  /** Runs the brightness of one region (one value per frame) through the limiter. */
  function run(drawn: number[], frame = FRAME): number[] {
    let state: FlashState | null = null;
    return drawn.map((value) => {
      state = limitFlash(state, value, frame);
      expect(state.shown).toBeLessThanOrEqual(value + 1e-9);
      expect(state.budget).toBeGreaterThanOrEqual(0);
      return state.shown;
    });
  }

  /**
   * Flashes in the worst one-second window: a flash is a rise and a fall of 10% or more of the
   * brightness range (WCAG 2.3.1).
   */
  function worstFlashCount(shown: number[], frame = FRAME): number {
    // Turning points of the curve, then the big swings between them, with their time.
    const swings: number[] = [];
    let anchor = shown[0] ?? 0;
    let direction = 0;
    shown.forEach((value, index) => {
      const delta = value - anchor;
      if (direction === 0 || Math.sign(delta) === direction) {
        if (Math.abs(delta) >= 0.1 && direction === 0) {
          direction = Math.sign(delta);
          swings.push(index * frame);
        }
        if (direction !== 0) {
          anchor = value;
        }
      } else if (Math.abs(delta) >= 0.1) {
        direction = Math.sign(delta);
        anchor = value;
        swings.push(index * frame);
      }
    });
    let worst = 0;
    swings.forEach((start, index) => {
      const inWindow = swings.slice(index).filter((time) => time < start + 1).length;
      worst = Math.max(worst, Math.floor(inWindow / 2));
    });
    return worst;
  }

  const strobe = (hz: number, seconds: number, low = 0, high = 1, frame = FRAME): number[] =>
    Array.from({ length: Math.round(seconds / frame) }, (_, index) =>
      Math.floor(index * frame * hz * 2 + 1e-6) % 2 === 1 ? high : low
    );
  const steady = (level: number, seconds: number): number[] =>
    Array.from({ length: Math.round(seconds / FRAME) }, () => level);

  it("leaves a steady picture alone", () => {
    expect(run(steady(0.6, 2))).toEqual(steady(0.6, 2));
  });

  it("never holds back going darker", () => {
    expect(run([0.9, 0.9, 0.1, 0.05])).toEqual([0.9, 0.9, 0.1, 0.05]);
  });

  it("lets something bright move into view, at any normal speed", () => {
    // A region fills with white in a quarter of a second, stays, and empties again.
    const passing = [
      ...steady(0.05, 1),
      ...Array.from({ length: 15 }, (_, index) => 0.05 + (index + 1) * 0.06),
      ...steady(0.95, 0.5),
      ...Array.from({ length: 15 }, (_, index) => 0.95 - (index + 1) * 0.06),
    ];

    run(passing).forEach((shown, index) => expect(shown).toBeCloseTo(passing[index] ?? 0, 6));
  });

  it("small ripples cost nothing, however many", () => {
    const ripples = Array.from({ length: 600 }, (_, frame) => 0.4 + (frame % 5) * 0.009);

    expect(run(ripples)).toEqual(ripples);
  });

  it("the counting used below sees a strobe for what it is", () => {
    expect(worstFlashCount(strobe(10, 3))).toBe(10);
    expect(worstFlashCount(strobe(3, 3))).toBe(3);
    expect(worstFlashCount(steady(0.5, 3))).toBe(0);
  });

  it.each([4, 5, 7.5, 10, 15, 20, 30])(
    "a full %f Hz strobe comes out as three flashes a second at most, then nearly none",
    (hz) => {
      const shown = run(strobe(hz, 6));

      expect(worstFlashCount(shown)).toBeLessThanOrEqual(3);
      // Once the budget is spent: what is left is well below what counts as a flash.
      expect(Math.max(...shown.slice(120))).toBeLessThan(FLASH_COST);
    }
  );

  it("milder strobes, odd rhythms and other frame rates are held to three a second too", () => {
    // A fixed pseudo-random sequence: the test is the same every time.
    let seed = 7;
    const random = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (const frame of [1 / 30, 1 / 60, 1 / 144]) {
      for (const [low, high] of [
        [0.3, 0.7],
        [0.05, 0.16],
        [0, 0.5],
      ] as const) {
        for (const hz of [4, 6, 9, 14]) {
          const shown = run(strobe(hz, 5, low, high, frame), frame);
          expect(worstFlashCount(shown, frame), `${hz} Hz ${low}-${high}`).toBeLessThanOrEqual(3);
        }
      }
      for (let round = 0; round < 40; round += 1) {
        const levels: number[] = [];
        while (levels.length < 5 / frame) {
          const level = random();
          const length = 1 + Math.floor((random() * 0.2) / frame);
          levels.push(...Array.from({ length }, () => level));
        }
        expect(worstFlashCount(run(levels, frame), frame), `round ${round}`).toBeLessThanOrEqual(3);
      }
    }
  });

  it("no rise is faster than the limit, however long a frame took", () => {
    expect(run([0, 1])[1]).toBeCloseTo(RISE_SPEED * FRAME, 6);
    // The game froze for two seconds, then a white frame.
    expect(run([0, 1], 2)[1]).toBeCloseTo(RISE_SPEED * LONGEST_FRAME, 6);
  });

  it("a cut from a dark place to a bright one is over in a fifth of a second", () => {
    const shown = run([...steady(0.05, 1), ...steady(0.95, 1)]);

    expect(shown[61]).toBeLessThan(0.3);
    expect(shown[60 + 12]).toBeCloseTo(0.95, 6);
  });

  it("after a strobe, a lasting change comes back within about a second", () => {
    const shown = run([...strobe(10, 3), ...steady(1, 1.5)]);

    expect(shown[shown.length - 1]).toBe(1);
  });

  it("the budget pays for three flashes in a second, and not for four", () => {
    expect(3 * FLASH_COST).toBeLessThanOrEqual(FLASH_BUDGET + FLASH_REFILL);
    expect(4 * FLASH_COST).toBeGreaterThan(FLASH_BUDGET + FLASH_REFILL);
  });
});
