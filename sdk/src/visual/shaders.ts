import {
  FLASH_BODY,
  FLASH_BUDGET,
  FLASH_COLUMNS,
  FLASH_COST,
  FLASH_REFILL,
  FLASH_ROWS,
  LONGEST_FRAME,
  RED_WEIGHT,
  RIPPLE_MAX,
  RIPPLE_SHARE,
  RISE_SPEED,
  SCREEN_RISE_SPEED,
} from "./flash.js";

/**
 * The shaders of the visual pass, for Three.js's `ShaderMaterial` (which supplies `position`
 * and `uv`). The picture that comes in is the finished one, in display colours, as it is or
 * would be on the canvas; it goes out the same way. So no tone mapping or output conversion
 * happens here.
 */

const number = (value: number): string => value.toFixed(8);

export const VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * Colour filter, brightness and contrast: the picture's display colour in, graded linear light
 * out. The same maths as `gradeColor` in color.ts.
 */
const GRADE = /* glsl */ `
uniform mat3 uColorMatrix;
uniform float uBrightness;
uniform float uContrast;

vec3 saToLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}

vec3 saToDisplay(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

vec3 saGrade(vec3 display) {
  vec3 c = saToLinear(clamp(display, 0.0, 1.0));
  c = max(uColorMatrix * c, 0.0);
  // Darker: everything is dimmed, white too. Brighter: dark areas come up, white stays white.
  c = uBrightness <= 1.0 ? c * uBrightness : pow(c, vec3(1.0 / uBrightness));
  #ifdef SA_CONTRAST
    c = saToLinear(max((saToDisplay(c) - 0.5) * uContrast + 0.5, 0.0));
  #endif
  return min(c, 1.0);
}
`;

/**
 * Flash limiter, per pixel. The levels are brightness and saturated red. \`tShown\` keeps what
 * was shown at the last frame (two levels of 16 bits); \`tShare\` how much of a rise each region
 * lets through now. A pixel that did not get brighter is never touched.
 */
const LIMIT = /* glsl */ `
uniform sampler2D tShown;

vec2 saLevels(vec3 c) {
  return vec2(
    dot(c, vec3(0.2126, 0.7152, 0.0722)),
    ${number(RED_WEIGHT)} * max(c.r - c.g - c.b, 0.0)
  );
}

vec4 saPack(vec2 levels) {
  vec2 v = floor(clamp(levels / vec2(1.0, ${number(RED_WEIGHT)}), 0.0, 1.0) * 65535.0 + 0.5);
  vec2 high = floor(v / 256.0);
  return vec4(high.x, v.x - high.x * 256.0, high.y, v.y - high.y * 256.0) / 255.0;
}

vec2 saUnpack(vec4 bytes) {
  vec4 b = floor(bytes * 255.0 + 0.5);
  return vec2(b.r * 256.0 + b.g, b.b * 256.0 + b.a) / 65535.0 * vec2(1.0, ${number(RED_WEIGHT)});
}

// The part of the pixel's light that was there at the last frame already: 1 if it did not rise.
float saKept(vec2 levels, vec2 before) {
  vec2 ratio = before / max(levels, 0.00001);
  vec2 rose = step(before + 0.0001, levels);
  return min(1.0, min(mix(1.0, ratio.x, rose.x), mix(1.0, ratio.y, rose.y)));
}
`;

/** Pixels per side of the blocks that are averaged first. */
export const BLOCK = 8;

/**
 * Flash limiter, step 1: average levels of each block of 8 × 8 pixels, every pixel counted.
 * rg: as the game draws it now; ba: with every rise since the last frame taken away.
 */
export const BLOCKS_SHADER = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec2 uSize;
${GRADE}
${LIMIT}
void main() {
  vec2 corner = floor(gl_FragCoord.xy) * ${number(BLOCK)};
  vec4 sum = vec4(0.0);
  for (int y = 0; y < ${BLOCK}; y++) {
    for (int x = 0; x < ${BLOCK}; x++) {
      vec2 at = corner + vec2(float(x), float(y)) + 0.5;
      vec2 inside = step(at, uSize);
      vec2 levels = saLevels(saGrade(texture2D(tDiffuse, at / uSize).rgb));
      float kept = saKept(levels, saUnpack(texture2D(tShown, at / uSize)));
      sum += vec4(levels, levels * kept) * inside.x * inside.y;
    }
  }
  gl_FragColor = sum / ${number(BLOCK * BLOCK)};
}
`;

/** Flash limiter, step 2: the same averages for whole regions of SA_BLOCKS_X × SA_BLOCKS_Y blocks. */
export const REGIONS_SHADER = /* glsl */ `
uniform sampler2D tBlocks;
uniform vec2 uBlocks;
uniform vec2 uSize;

void main() {
  vec2 blocks = vec2(float(SA_BLOCKS_X), float(SA_BLOCKS_Y));
  vec2 corner = floor(gl_FragCoord.xy) * blocks;
  vec4 sum = vec4(0.0);
  for (int y = 0; y < SA_BLOCKS_Y; y++) {
    for (int x = 0; x < SA_BLOCKS_X; x++) {
      vec2 at = corner + vec2(float(x), float(y)) + 0.5;
      vec2 inside = step(at, uBlocks);
      sum += texture2D(tBlocks, at / uBlocks) * inside.x * inside.y;
    }
  }
  // Regions at the border can lie partly (or wholly) outside of the picture.
  vec2 covered = clamp(uSize / ${number(BLOCK)} - corner, vec2(0.0), blocks);
  float area = covered.x * covered.y;
  gl_FragColor = area > 0.0 ? sum / area : vec4(0.0);
}
`;

/**
 * The state of every region: brightness in the lower half of the texture, red in the upper
 * half. r: level shown, g: budget, b: ripple, a: fallen. The rules are those of flash.ts.
 */
const STATE = /* glsl */ `
uniform sampler2D tRegions;
uniform sampler2D tState;
uniform float uSeconds;

float saRipple(vec4 state) {
  return min(${number(RIPPLE_MAX)}, ${number(RIPPLE_SHARE)} * state.r);
}

float saBudget(vec4 state) {
  return min(${number(FLASH_BUDGET)}, state.g + ${number(FLASH_REFILL)} * uSeconds);
}
`;

/** Flash limiter, step 3: how much of its rise each region may show now (0 to 1). */
export const SHARE_SHADER = /* glsl */ `
uniform vec2 uRegions;
varying vec2 vUv;
${STATE}
// Share of the rise from \`low\` to \`high\` that keeps the region at the level it may show.
float saShare(vec4 state, float high, float low) {
  float wanted = high - state.r;
  if (wanted <= 0.0 || high - low < 0.00001) {
    return 1.0;
  }
  float free = max(0.0, saRipple(state) - state.b);
  float paid = min(max(0.0, wanted - free), state.a);
  float payable = saBudget(state) * ${number(FLASH_BODY / FLASH_COST)};
  float rise = payable >= paid ? wanted : free + payable;
  rise = min(rise, ${number(RISE_SPEED)} * min(uSeconds, ${number(LONGEST_FRAME)}));
  return rise >= wanted ? 1.0 : clamp((state.r + rise - low) / (high - low), 0.0, 1.0);
}

// The same for the average of the whole screen, which has only a speed limit.
float saScreenShare(float shown, float high, float low) {
  float wanted = high - shown;
  float rise = ${number(SCREEN_RISE_SPEED)} * min(uSeconds, ${number(LONGEST_FRAME)});
  if (wanted <= rise || high - low < 0.00001) {
    return 1.0;
  }
  return clamp((shown + rise - low) / (high - low), 0.0, 1.0);
}

void main() {
  vec4 level = texture2D(tRegions, vUv);
  vec4 brightness = texture2D(tState, vec2(vUv.x, vUv.y * 0.5));
  vec4 red = texture2D(tState, vec2(vUv.x, vUv.y * 0.5 + 0.5));
  float share = min(saShare(brightness, level.r, level.b), saShare(red, level.g, level.a));

  vec4 screen = vec4(0.0);
  vec2 shown = vec2(0.0);
  for (int y = 0; y < ${FLASH_ROWS}; y++) {
    for (int x = 0; x < ${FLASH_COLUMNS}; x++) {
      vec2 at = (vec2(float(x), float(y)) + 0.5) / vec2(${number(FLASH_COLUMNS)}, ${number(FLASH_ROWS)});
      screen += texture2D(tRegions, at);
      shown.x += texture2D(tState, vec2(at.x, at.y * 0.5)).r;
      shown.y += texture2D(tState, vec2(at.x, at.y * 0.5 + 0.5)).r;
    }
  }
  float count = uRegions.x * uRegions.y;
  screen /= count;
  shown /= count;
  share = min(share, saScreenShare(shown.x, screen.r, screen.b));
  share = min(share, saScreenShare(shown.y, screen.g, screen.a));
  gl_FragColor = vec4(share, 0.0, 0.0, 1.0);
}
`;

/** Flash limiter, step 4: each region's state after this frame. */
export const STATE_SHADER = /* glsl */ `
uniform sampler2D tShare;
uniform float uReset;
varying vec2 vUv;
${STATE}
void main() {
  float isRed = step(0.5, vUv.y);
  vec2 cell = vec2(vUv.x, fract(vUv.y * 2.0));
  vec4 level = texture2D(tRegions, cell);
  vec4 state = texture2D(tState, vUv);
  float high = mix(level.r, level.g, isRed);
  float low = mix(level.b, level.a, isRed);
  if (uReset > 0.5) {
    gl_FragColor = vec4(high, ${number(FLASH_BUDGET)}, 0.0, ${number(FLASH_BODY)});
    return;
  }
  float share = texture2D(tShare, cell).r;
  float shown = share >= 1.0 ? high : low + share * (high - low);
  float size = saRipple(state);
  float position = min(state.b, size) + shown - state.r;
  float ripple = clamp(position, 0.0, size);
  float fallen = clamp(state.a - (position - ripple), 0.0, ${number(FLASH_BODY)});
  float cost = max(0.0, state.a - fallen) * ${number(FLASH_COST / FLASH_BODY)};
  gl_FragColor = vec4(shown, max(0.0, saBudget(state) - cost), ripple, fallen);
}
`;

/**
 * Flash limiter, step 5: the shares as a small picture that is stretched over the screen
 * without hard borders. Each region takes the strictest of its neighbours, so the blend
 * between two regions never lets through more than either may.
 */
export const SOFT_SHARE_SHADER = /* glsl */ `
uniform sampler2D tShare;
uniform float uReset;
varying vec2 vUv;

void main() {
  vec2 cells = vec2(${number(FLASH_COLUMNS)}, ${number(FLASH_ROWS)});
  float share = 1.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 at = floor(vUv * cells) + vec2(float(x), float(y));
      share = min(share, texture2D(tShare, (clamp(at, vec2(0.0), cells - 1.0) + 0.5) / cells).r);
    }
  }
  gl_FragColor = vec4(max(share, uReset), 0.0, 0.0, 1.0);
}
`;

/** What to multiply the pixel's light by. */
const LIMIT_PIXEL = /* glsl */ `
uniform sampler2D tShare;
uniform vec2 uShareScale;

float saLimit(vec3 c) {
  float kept = saKept(saLevels(c), saUnpack(texture2D(tShown, vUv)));
  return mix(kept, 1.0, clamp(texture2D(tShare, vUv * uShareScale).r, 0.0, 1.0));
}
`;

/** Flash limiter, step 6: remembers the levels shown now, for the next frame. */
export const SHOWN_SHADER = /* glsl */ `
uniform sampler2D tDiffuse;
varying vec2 vUv;
${GRADE}
${LIMIT}
${LIMIT_PIXEL}
void main() {
  vec3 c = saGrade(texture2D(tDiffuse, vUv).rgb);
  gl_FragColor = saPack(saLevels(c * saLimit(c)));
}
`;

/** A plain copy, to keep the levels shown when the picture changes size. */
export const COPY_SHADER = /* glsl */ `
uniform sampler2D tDiffuse;
varying vec2 vUv;

void main() {
  gl_FragColor = texture2D(tDiffuse, vUv);
}
`;

/**
 * Outlines, step 1: for every pixel and role, how far the nearest pixel of a tagged object on
 * the same row is (0 to 1 for 0 to SA_REACH + 1 pixels; 1 is "none near").
 */
export const SPREAD_SHADER = /* glsl */ `
uniform sampler2D tMask;
uniform vec2 uTexel;
varying vec2 vUv;

void main() {
  vec3 nearest = vec3(1.0);
  for (int i = -SA_REACH; i <= SA_REACH; i++) {
    vec3 tagged = step(0.5, texture2D(tMask, vUv + vec2(float(i) * uTexel.x, 0.0)).rgb);
    nearest = min(nearest, mix(vec3(1.0), vec3(abs(float(i)) / float(SA_REACH + 1)), tagged));
  }
  gl_FragColor = vec4(nearest, 1.0);
}
`;

/** The picture the player sees: grading, flash limit, then outlines around tagged objects. */
export const COMPOSITE_SHADER = /* glsl */ `
uniform sampler2D tDiffuse;
varying vec2 vUv;
${GRADE}
#ifdef SA_FLASH
${LIMIT}
${LIMIT_PIXEL}
#endif
#ifdef SA_OUTLINE
  uniform sampler2D tSpread;
  uniform vec2 uTexel;
  uniform float uWidth;
  uniform float uEdgeWidth;
  uniform vec3 uLine[3];
  uniform vec3 uEdge[3];

  vec3 saPick(vec3 strength, vec3 a, vec3 b, vec3 c) {
    return strength.r >= strength.g && strength.r >= strength.b ? a : (strength.g >= strength.b ? b : c);
  }

  float saMost(vec3 v) {
    return max(v.r, max(v.g, v.b));
  }
#endif

void main() {
  vec4 texel = texture2D(tDiffuse, vUv);
  vec3 c = saGrade(texel.rgb);
  float alpha = texel.a;
  #ifdef SA_FLASH
    c *= saLimit(c);
  #endif
  #ifdef SA_OUTLINE
    // Outlines, step 2: from the distances along the rows to the distance to each role's
    // nearest object. Around it: a line in the role's colour, then a thin edge that contrasts
    // with the line, so it shows on any background.
    vec3 nearest = vec3(100000.0);
    for (int i = -SA_REACH; i <= SA_REACH; i++) {
      float dy = float(i);
      vec3 dx = floor(texture2D(tSpread, vUv + vec2(0.0, dy * uTexel.y)).rgb * float(SA_REACH + 1) + 0.5);
      nearest = min(nearest, dx * dx + dy * dy);
    }
    vec3 far = sqrt(nearest);
    vec3 inside = 1.0 - step(0.5, far);
    // No line over the object itself, nor over one of a role that matters more.
    vec3 free = 1.0 - vec3(inside.r, max(inside.r, inside.g), saMost(inside));
    vec3 line = clamp(uWidth + 1.0 - far, 0.0, 1.0) * free;
    vec3 edge = clamp(uWidth + uEdgeWidth + 1.0 - far, 0.0, 1.0) * free;
    c = mix(c, saPick(edge, uEdge[0], uEdge[1], uEdge[2]), saMost(edge));
    c = mix(c, saPick(line, uLine[0], uLine[1], uLine[2]), saMost(line));
    alpha = mix(alpha, 1.0, saMost(edge));
  #endif
  gl_FragColor = vec4(saToDisplay(c), alpha);
}
`;
