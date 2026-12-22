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
  SHARE_RECOVERY,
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
    vec3 fromMiddle = clamp(saToDisplay(c), 0.0, 1.0) - 0.5;
    // Above 1, a curve that ends in black and white: dark places keep their detail.
    vec3 spread = uContrast < 1.0
      ? abs(fromMiddle) * uContrast
      : 0.5 - 0.5 * pow(max(1.0 - 2.0 * abs(fromMiddle), 0.0), vec3(uContrast));
    c = saToLinear(0.5 + sign(fromMiddle) * spread);
  #endif
  return min(c, 1.0);
}

// How much of the web page behind a see-through canvas the pixel covers. Its colour has been
// multiplied by that; light that only adds to the page (alpha 0) counts as its own cover.
float saCover(vec4 texel) {
  vec4 t = clamp(texel, 0.0, 1.0);
  return max(t.a, max(t.r, max(t.g, t.b)));
}

vec3 saGradeTexel(vec4 texel, float cover) {
  return cover > 0.0 ? saGrade(clamp(texel.rgb, 0.0, 1.0) / cover) : vec3(0.0);
}
`;

/**
 * Flash limiter, per pixel. The levels are brightness and saturated red. `tShown` keeps what
 * was shown at the last frame (two levels of 16 bits); `tShare` how much of a rise each region
 * lets through now. A pixel that did not get brighter or redder is never touched. Too much red
 * is taken out by fading the colour towards a grey of the same brightness: making it darker
 * would turn a red flash into a dark one.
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

// The part of the pixel's brightness (x) and redness (y) that was there at the last frame
// already: 1 if it did not rise.
vec2 saKept(vec2 levels, vec2 before) {
  vec2 rose = step(before + 0.0001, levels);
  return min(vec2(1.0), mix(vec2(1.0), before / max(levels, 0.00001), rose));
}
`;

/** Pixels per side of the blocks that are averaged first. */
export const BLOCK = 8;

/**
 * Flash limiter, step 1: average levels of each block of 8 × 8 pixels, every pixel counted.
 * Lower half of the texture, rg: as the game draws it now; ba: with every rise since the last
 * frame taken away. Upper half, rg: what was shown at the last frame.
 */
export const BLOCKS_SHADER = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec2 uSize;
uniform vec2 uBlocks;
${GRADE}
${LIMIT}
void main() {
  vec2 cell = floor(gl_FragCoord.xy);
  bool isBefore = cell.y >= uBlocks.y;
  vec2 corner = (isBefore ? cell - vec2(0.0, uBlocks.y) : cell) * ${number(BLOCK)};
  vec4 sum = vec4(0.0);
  float count = 0.0;
  for (int y = 0; y < ${BLOCK}; y++) {
    for (int x = 0; x < ${BLOCK}; x++) {
      vec2 at = corner + vec2(float(x), float(y)) + 0.5;
      float inside = step(at.x, uSize.x) * step(at.y, uSize.y);
      count += inside;
      vec2 before = saUnpack(texture2D(tShown, at / uSize));
      if (isBefore) {
        sum += vec4(before, 0.0, 0.0) * inside;
      } else {
        vec4 texel = texture2D(tDiffuse, at / uSize);
        float cover = saCover(texel);
        vec2 levels = saLevels(saGradeTexel(texel, cover) * cover);
        vec2 kept = saKept(levels, before);
        // What is dimmed loses red too.
        sum += vec4(levels, levels * kept * vec2(1.0, kept.x)) * inside;
      }
    }
  }
  gl_FragColor = sum / max(count, 1.0);
}
`;

/**
 * Flash limiter, step 2: the same averages for each region. A block that lies across a border
 * counts for each side by its part there. SA_BLOCKS_X, SA_BLOCKS_Y: the most a region touches.
 */
export const REGIONS_SHADER = /* glsl */ `
uniform sampler2D tBlocks;
uniform vec2 uBlocks;
uniform vec2 uSize;

void main() {
  // In blocks.
  vec2 region = uSize / vec2(${number(BLOCK * FLASH_COLUMNS)}, ${number(BLOCK * FLASH_ROWS)});
  vec2 cell = floor(gl_FragCoord.xy);
  // The two halves of the texture, as in step 1.
  float upper = step(${number(FLASH_ROWS)}, cell.y);
  vec2 from = (cell - vec2(0.0, upper * ${number(FLASH_ROWS)})) * region;
  vec4 sum = vec4(0.0);
  float area = 0.0;
  for (int y = 0; y < SA_BLOCKS_Y; y++) {
    for (int x = 0; x < SA_BLOCKS_X; x++) {
      vec2 block = floor(from) + vec2(float(x), float(y));
      vec2 part = max(min(from + region, block + 1.0) - max(from, block), 0.0);
      vec2 at = min(block, uBlocks - 1.0) + 0.5 + vec2(0.0, upper * uBlocks.y);
      sum += texture2D(tBlocks, at / vec2(uBlocks.x, 2.0 * uBlocks.y)) * part.x * part.y;
      area += part.x * part.y;
    }
  }
  gl_FragColor = sum / area;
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
uniform float uReset;

float saRipple(vec4 state) {
  return min(${number(RIPPLE_MAX)}, ${number(RIPPLE_SHARE)} * state.r);
}

float saBudget(vec4 state) {
  return min(${number(FLASH_BUDGET)}, state.g + ${number(FLASH_REFILL)} * uSeconds);
}
`;

/**
 * Flash limiter, step 3: each region's state after the last frame, from what was really shown
 * then. `uSeconds`: how long that frame took. `uReset`: it was the first one.
 */
export const STATE_SHADER = /* glsl */ `
varying vec2 vUv;
${STATE}
void main() {
  float isRed = step(0.5, vUv.y);
  vec4 before = texture2D(tRegions, vec2(vUv.x, fract(vUv.y * 2.0) * 0.5 + 0.5));
  float shown = mix(before.r, before.g, isRed);
  if (uReset > 0.5) {
    gl_FragColor = vec4(shown, ${number(FLASH_BUDGET)}, 0.0, ${number(FLASH_BODY)});
    return;
  }
  vec4 state = texture2D(tState, vUv);
  float size = saRipple(state);
  float position = min(state.b, size) + shown - state.r;
  float ripple = clamp(position, 0.0, size);
  float fallen = clamp(state.a - (position - ripple), 0.0, ${number(FLASH_BODY)});
  float cost = max(0.0, state.a - fallen) * ${number(FLASH_COST / FLASH_BODY)};
  gl_FragColor = vec4(shown, max(0.0, saBudget(state) - cost), ripple, fallen);
}
`;

/** The shares are drawn with this many pixels per region and side. */
export const SHARE_DETAIL = 8;

/**
 * Flash limiter, step 4: how much of its rise each region may show now (0 to 1), by its own
 * rules (r). g: the same, but once held back it is let go step by step: this one is for the
 * neighbours (`tHeld` is this texture at the last frame). `uReset`: this is the first frame,
 * shown as it is.
 */
export const SHARE_SHADER = /* glsl */ `
uniform sampler2D tHeld;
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

void main() {
  if (uReset > 0.5) {
    gl_FragColor = vec4(1.0);
    return;
  }
  vec4 level = texture2D(tRegions, vec2(vUv.x, vUv.y * 0.5));
  vec4 brightness = texture2D(tState, vec2(vUv.x, vUv.y * 0.5));
  vec4 red = texture2D(tState, vec2(vUv.x, vUv.y * 0.5 + 0.5));
  float own = min(saShare(brightness, level.r, level.b), saShare(red, level.g, level.a));
  float held = min(own, texture2D(tHeld, vUv).g + ${number(SHARE_RECOVERY)} * uSeconds);
  gl_FragColor = vec4(own, held, 0.0, 1.0);
}
`;

/**
 * Flash limiter, step 5: the shares as a small picture that is stretched over the screen. No
 * pixel gets more than its own region may show; around a region that is held back, the
 * neighbours fade from its share to their own within half a region, so no border shows.
 */
export const SOFT_SHARE_SHADER = /* glsl */ `
uniform sampler2D tShare;
varying vec2 vUv;

void main() {
  vec2 cells = vec2(${number(FLASH_COLUMNS)}, ${number(FLASH_ROWS)});
  vec2 at = vUv * cells;
  float share = texture2D(tShare, (floor(at) + 0.5) / cells).r;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      if (x == 0 && y == 0) {
        continue;
      }
      vec2 cell = floor(at) + vec2(float(x), float(y));
      vec2 away = max(max(cell - at, at - cell - 1.0), 0.0);
      // The first pixel outside still counts as inside: the stretching mixes it in.
      float fade = max(0.0, length(away) - ${number(1 / SHARE_DETAIL)}) / ${number(0.5 - 1 / SHARE_DETAIL)};
      vec2 from = (clamp(cell, vec2(0.0), cells - 1.0) + 0.5) / cells;
      share = min(share, texture2D(tShare, from).g + fade);
    }
  }
  gl_FragColor = vec4(share, 0.0, 0.0, 1.0);
}
`;

/**
 * Flash limiter, step 6: how much of what is left of the rises the screen as a whole may show
 * (one pixel). Its average has only a speed limit.
 */
export const WHOLE_SHADER = /* glsl */ `
${STATE}
uniform sampler2D tSoft;

// Average over the region at \`at\` (0 to 1) of the shares that step 5 drew.
float saSoft(vec2 at) {
  vec2 quarter = 0.25 / vec2(${number(FLASH_COLUMNS)}, ${number(FLASH_ROWS)});
  vec2 other = vec2(quarter.x, -quarter.y);
  return 0.25 * (
    texture2D(tSoft, at + quarter).r + texture2D(tSoft, at - quarter).r +
    texture2D(tSoft, at + other).r + texture2D(tSoft, at - other).r
  );
}

float saScreenShare(float shown, float high, float low) {
  float wanted = high - shown;
  float rise = ${number(SCREEN_RISE_SPEED)} * min(uSeconds, ${number(LONGEST_FRAME)});
  if (wanted <= rise || high - low < 0.00001) {
    return 1.0;
  }
  return clamp((shown + rise - low) / (high - low), 0.0, 1.0);
}

void main() {
  if (uReset > 0.5) {
    gl_FragColor = vec4(1.0);
    return;
  }
  vec4 sum = vec4(0.0);
  vec2 shown = vec2(0.0);
  for (int y = 0; y < ${FLASH_ROWS}; y++) {
    for (int x = 0; x < ${FLASH_COLUMNS}; x++) {
      vec2 at = (vec2(float(x), float(y)) + 0.5) / vec2(${number(FLASH_COLUMNS)}, ${number(FLASH_ROWS)});
      vec4 level = texture2D(tRegions, vec2(at.x, at.y * 0.5));
      sum += vec4(mix(level.ba, level.rg, saSoft(at)), level.ba);
      shown.x += texture2D(tState, vec2(at.x, at.y * 0.5)).r;
      shown.y += texture2D(tState, vec2(at.x, at.y * 0.5 + 0.5)).r;
    }
  }
  sum /= ${number(FLASH_COLUMNS * FLASH_ROWS)};
  shown /= ${number(FLASH_COLUMNS * FLASH_ROWS)};
  gl_FragColor = vec4(min(saScreenShare(shown.x, sum.x, sum.z), saScreenShare(shown.y, sum.y, sum.w)));
}
`;

/** The pixel's light `c` (its cover included), with the rise its region may show. */
const LIMIT_PIXEL = /* glsl */ `
uniform sampler2D tShare;
uniform sampler2D tWhole;

vec3 saLimit(vec3 c) {
  vec2 levels = saLevels(c);
  vec2 kept = saKept(levels, saUnpack(texture2D(tShown, vUv)));
  float share = texture2D(tShare, vUv).r * texture2D(tWhole, vec2(0.5)).r;
  vec2 part = mix(kept, vec2(1.0), clamp(share, 0.0, 1.0));
  if (part.y < 1.0) {
    // Between a grey of brightness x (red minus green minus blue: -x) and the colour itself.
    float red = levels.y / ${number(RED_WEIGHT)};
    c = mix(vec3(levels.x), c, (red * part.y + levels.x) / (red + levels.x));
  }
  return c * part.x;
}
`;

/** Flash limiter, step 7: remembers the levels shown now, for the next frame. */
export const SHOWN_SHADER = /* glsl */ `
uniform sampler2D tDiffuse;
varying vec2 vUv;
${GRADE}
${LIMIT}
${LIMIT_PIXEL}
void main() {
  vec4 texel = texture2D(tDiffuse, vUv);
  float cover = saCover(texel);
  vec3 c = saGradeTexel(texel, cover) * cover;
  gl_FragColor = saPack(saLevels(saLimit(c)));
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
  vec4 nearest = vec4(1.0);
  for (int i = -SA_REACH; i <= SA_REACH; i++) {
    vec4 tagged = step(0.5, texture2D(tMask, vUv + vec2(float(i) * uTexel.x, 0.0)));
    nearest = min(nearest, mix(vec4(1.0), vec4(abs(float(i)) / float(SA_REACH + 1)), tagged));
  }
  gl_FragColor = nearest;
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
  uniform vec3 uLine[4];
  uniform vec3 uEdge[4];

  float saMost(vec4 v) {
    return max(max(v.r, v.g), max(v.b, v.a));
  }

  // Every role at once, which no object has: something else was drawn over the scene here.
  bool saIsInset(vec4 near) {
    return saMost(near) < 0.001;
  }

  vec3 saPick(vec4 strength, vec3 a, vec3 b, vec3 c, vec3 d) {
    float most = saMost(strength);
    return strength.r >= most ? a : (strength.g >= most ? b : (strength.b >= most ? c : d));
  }
#endif

void main() {
  vec4 texel = texture2D(tDiffuse, vUv);
  float cover = saCover(texel);
  vec3 c = saGradeTexel(texel, cover);
  float alpha = texel.a;
  #ifdef SA_FLASH
    if (cover > 0.0) {
      c = saLimit(c * cover) / cover;
    }
  #endif
  vec3 display = saToDisplay(c) * cover;
  #ifdef SA_OUTLINE
    // Outlines, step 2: from the distances along the rows to the distance to each role's
    // nearest object. Around it: a line in the role's colour, then a thin edge that contrasts
    // with the line, so it shows on any background.
    vec4 nearest = vec4(100000.0);
    for (int i = -SA_REACH; i <= SA_REACH; i++) {
      float dy = float(i);
      vec4 near = texture2D(tSpread, vUv + vec2(0.0, dy * uTexel.y));
      vec4 dx = floor((saIsInset(near) ? vec4(1.0) : near) * float(SA_REACH + 1) + 0.5);
      nearest = min(nearest, dx * dx + dy * dy);
    }
    vec4 far = sqrt(nearest);
    vec4 inside = 1.0 - step(0.5, far);
    // No line over the object itself, nor over one of a role that matters more.
    float taken = max(inside.r, inside.g);
    vec4 free = 1.0 - vec4(inside.r, taken, max(taken, inside.b), saMost(inside));
    vec4 line = clamp(uWidth + 1.0 - far, 0.0, 1.0) * free;
    vec4 edge = clamp(uWidth + uEdgeWidth + 1.0 - far, 0.0, 1.0) * free;
    if (saMost(edge) > 0.0 && !saIsInset(texture2D(tSpread, vUv))) {
      c = saToLinear(display);
      c = mix(c, saPick(edge, uEdge[0], uEdge[1], uEdge[2], uEdge[3]), saMost(edge));
      c = mix(c, saPick(line, uLine[0], uLine[1], uLine[2], uLine[3]), saMost(line));
      display = saToDisplay(c);
      alpha = mix(alpha, 1.0, saMost(edge));
    }
  #endif
  gl_FragColor = vec4(display, alpha);
}
`;
