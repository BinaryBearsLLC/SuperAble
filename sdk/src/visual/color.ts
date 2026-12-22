import type { ColorblindMode } from "../core/types.js";

/** A colour as red, green and blue, each from 0 to 1. */
export type Rgb = readonly [number, number, number];
/** A 3×3 matrix, row by row. */
export type Matrix3 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export const IDENTITY: Matrix3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/**
 * How a colour looks with each colour vision deficiency, in linear RGB (Machado, Oliveira &
 * Fernandes, 2009, full severity). Rows add up to 1, so greys stay grey.
 */
const SIMULATION: Readonly<Record<Exclude<ColorblindMode, "none">, Matrix3>> = {
  protanopia: [
    0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998,
  ],
  deuteranopia: [
    0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881,
  ],
  tritanopia: [
    1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039,
  ],
};

/**
 * Where the part of a colour the player cannot see is moved to (daltonization): red-green
 * differences go to brightness and blue, blue-yellow differences to red and green.
 */
const SHIFT: Readonly<Record<Exclude<ColorblindMode, "none">, Matrix3>> = {
  protanopia: [0, 0, 0, 0.7, 1, 0, 0.7, 0, 1],
  deuteranopia: [0, 0, 0, 0.7, 1, 0, 0.7, 0, 1],
  tritanopia: [1, 0, 0.7, 0, 1, 0.7, 0, 0, 0],
};

export function multiply(a: Matrix3, b: Matrix3): Matrix3 {
  const cell = (row: number, column: number): number =>
    (a[row * 3] ?? 0) * (b[column] ?? 0) +
    (a[row * 3 + 1] ?? 0) * (b[3 + column] ?? 0) +
    (a[row * 3 + 2] ?? 0) * (b[6 + column] ?? 0);
  return [
    cell(0, 0),
    cell(0, 1),
    cell(0, 2),
    cell(1, 0),
    cell(1, 1),
    cell(1, 2),
    cell(2, 0),
    cell(2, 1),
    cell(2, 2),
  ];
}

export function transform(matrix: Matrix3, [r, g, b]: Rgb): Rgb {
  return [
    matrix[0] * r + matrix[1] * g + matrix[2] * b,
    matrix[3] * r + matrix[4] * g + matrix[5] * b,
    matrix[6] * r + matrix[7] * g + matrix[8] * b,
  ];
}

/** How a colour (linear RGB) looks to a player with this colour vision deficiency. */
export function simulate(mode: ColorblindMode, color: Rgb): Rgb {
  return mode === "none" ? color : transform(SIMULATION[mode], color);
}

/**
 * The colour filter for a player's colour vision, as one matrix for linear RGB: it takes what
 * the player cannot tell apart and moves it to where they can (corrected = colour + shift ×
 * (colour - simulated colour)). It does not give back missing colours: it makes colours that
 * looked the same look different. Greys and white are left alone.
 */
export function getColorMatrix(mode: ColorblindMode): Matrix3 {
  if (mode === "none") {
    return IDENTITY;
  }
  const simulation = SIMULATION[mode];
  const lost = IDENTITY.map((value, index) => value - (simulation[index] ?? 0)) as unknown;
  const moved = multiply(SHIFT[mode], lost as Matrix3);
  return IDENTITY.map((value, index) => value + (moved[index] ?? 0)) as unknown as Matrix3;
}

/** sRGB (what colour pickers and CSS use) to linear light, one channel. */
export function srgbToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(value: number): number {
  return value <= 0.0031308 ? value * 12.92 : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
}

/** Relative luminance (WCAG) of a linear RGB colour: 0 is black, 1 is white. */
export function luminance([r, g, b]: Rgb): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export interface Grade {
  readonly matrix: Matrix3;
  /** 0.5 to 1.5: below 1 dims the whole picture, above 1 lifts the dark areas. */
  readonly brightness: number;
  /**
   * 0.5 to 1.5: spreads colours away from middle grey (or towards it). Above 1 along a curve that
   * ends in black and white, so that nothing dark or bright melts together there.
   */
  readonly contrast: number;
}

/**
 * What the visual pass does to one colour (linear RGB in and out): colour filter, brightness,
 * contrast. The shader does the same; this version is for tests and tools.
 */
export function gradeColor(color: Rgb, { matrix, brightness, contrast }: Grade): Rgb {
  const filtered = transform(matrix, color);
  return filtered.map((channel) => {
    let value = Math.max(0, channel);
    // Darker: everything is dimmed, white too. Brighter: dark areas come up, white stays white.
    value = brightness <= 1 ? value * brightness : Math.pow(value, 1 / brightness);
    if (contrast !== 1) {
      const fromMiddle = linearToSrgb(Math.min(1, value)) - 0.5;
      const spread =
        contrast < 1
          ? Math.abs(fromMiddle) * contrast
          : 0.5 - 0.5 * Math.pow(1 - 2 * Math.abs(fromMiddle), contrast);
      value = srgbToLinear(0.5 + Math.sign(fromMiddle) * spread);
    }
    return value;
  }) as unknown as Rgb;
}

/** Reads "#rgb", "#rrggbb" or 0xrrggbb as an sRGB colour; null when it is none of them. */
export function parseColor(value: unknown): Rgb | null {
  let hex: number;
  if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffffff) {
    hex = value;
  } else if (typeof value === "string") {
    const text = value.trim().replace(/^#/, "");
    const full = /^[0-9a-f]{3}$/i.test(text)
      ? text
          .split("")
          .map((digit) => digit + digit)
          .join("")
      : text;
    if (!/^[0-9a-f]{6}$/i.test(full)) {
      return null;
    }
    hex = Number.parseInt(full, 16);
  } else {
    return null;
  }
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

/** An sRGB colour as "#rrggbb". */
export function toHex(color: Rgb): string {
  return `#${color
    .map((channel) =>
      Math.round(Math.max(0, Math.min(1, channel)) * 255)
        .toString(16)
        .padStart(2, "0")
    )
    .join("")}`;
}

export function toLinear(color: Rgb): Rgb {
  return [srgbToLinear(color[0]), srgbToLinear(color[1]), srgbToLinear(color[2])];
}

/** Contrast ratio (WCAG) between two relative luminances, from 1 to 21. */
export function contrastRatio(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/**
 * The edge drawn next to an outline of this colour (sRGB) so the outline stands out on any
 * background: black next to light colours, white next to dark ones. Either way the two differ
 * by at least 4.5:1.
 */
export function getEdgeColor(color: Rgb): Rgb {
  const light = luminance(toLinear(color));
  return contrastRatio(light, 0) >= contrastRatio(light, 1) ? [0, 0, 0] : [1, 1, 1];
}
