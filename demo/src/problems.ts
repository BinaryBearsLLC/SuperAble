import type { A11yConfig, DeepReadonly, SuperAble } from "superable";

/** An accessibility problem built into the scene on purpose, and what removes it. */
export interface Problem {
  id: string;
  title: string;
  /** Who is affected and how. */
  impact: string;
  /** The SuperAble feature that removes it. */
  fix: string;
  /** Roadmap milestone that ships the fix. */
  milestone: string;
  /** Optional button that triggers the problem on demand. */
  trigger?: "flash" | "beep";
  /** Present when the fix is in this build. */
  ready?: {
    /** Where the player turns it on in the game's accessibility settings. */
    howTo: string;
    /** True while the player's settings remove the problem (SuperAble says so, not the demo). */
    isOn(config: DeepReadonly<A11yConfig>, a11y: SuperAble): boolean;
    /** The lines this game added for the fix (see main.ts). */
    code: string;
  };
}

export const PROBLEMS: ReadonlyArray<Problem> = [
  {
    id: "beep",
    title: "Beeps from off-screen speakers",
    impact: "Deaf and hard-of-hearing players miss the warning and where it comes from.",
    fix: "Captions and sound radar",
    milestone: "2",
    trigger: "beep",
    ready: {
      howTo: "In the Accessibility tab (Alt+A), turn on No sound, or Captions and Sound radar.",
      isOn: (config) => config.paceAudio.captionsEnabled || config.paceAudio.soundRadarEnabled,
      code: `// Every time the game plays the beep:
const position =
  speaker.getWorldPosition(cuePosition);
a11y.audio.emitCue({
  label: "Beep",
  position,
  category: "danger",
});
gain.gain.value =
  0.25 * a11y.audio.getGain("sfx");

// Every frame: draw a11y.audio.getCues()
// as captions and radar markers, with
// an icon per category (cue-view.ts).
drawCues();`,
    },
  },
  {
    id: "speed",
    title: "Fast-moving enemy",
    impact: "Hard to follow with slower reactions or limited motor control.",
    fix: "Game speed and pause",
    milestone: "2",
    ready: {
      howTo: "In the Accessibility tab, under Game, pick a slower speed or pause the game.",
      isOn: (config) => config.paceAudio.gameSpeed < 1 || config.paceAudio.paused,
      code: `// Game loop: simulate with SuperAble's
// delta instead of the raw one.
const delta = a11y.pace.getDelta(rawDelta);`,
    },
  },
  {
    id: "hold",
    title: "Hold Shift to sprint",
    impact: "Holding a key is hard with one hand or limited strength.",
    fix: "Hold-to-toggle and key remapping",
    milestone: "3A",
    ready: {
      howTo: "In the Accessibility tab, turn on One hand, or Sprint: press once under Controls.",
      isOn: (_config, a11y) =>
        a11y.input.getActions().some((action) => action.id === "sprint" && action.toggle),
      code: `// Once: the game's actions and keys.
a11y.input.defineActions({
  sprint: {
    label: "Sprint",
    defaultKeys: ["ShiftLeft"],
    supportsToggle: true,
  },
});

// Game loop: ask for the action, not
// for the key.
if (a11y.input.isActive("sprint")) {
  speed = SPRINT_SPEED;
}`,
    },
  },
  {
    id: "push",
    title: "Press E fast to push the enemy back",
    impact: "Rapid presses hurt or are impossible with limited strength or stamina.",
    fix: "Anti-mashing: hold instead",
    milestone: "3A",
    ready: {
      howTo: "In the Accessibility tab, turn on One hand, or Push the enemy back: hold.",
      isOn: (_config, a11y) =>
        a11y.input.getActions().some((action) => action.id === "push" && action.antiMash),
      code: `// Once, with the other actions:
push: {
  label: "Push the enemy back",
  defaultKeys: ["KeyE"],
  supportsAntiMash: true,
},

// Game loop: every press fills the bar.
// With anti-mashing on, holding the key
// keeps producing presses.
if (a11y.input.isTriggered("push")) {
  pushCharge += 0.12;
}`,
    },
  },
  {
    id: "keys",
    title: "Keyboard and mouse only, many keys at once",
    impact: "Players with an adaptive controller or a single switch cannot play.",
    fix: "Gamepad support and one-switch scanning",
    milestone: "3B",
    ready: {
      howTo:
        "A gamepad works right away (Start plays). For a single button, turn on One-switch scanning in the Accessibility tab.",
      isOn: (config) => config.input.oneSwitchEnabled,
      code: `// Gamepad inputs sit next to the keys.
jump: {
  label: "Jump",
  defaultKeys: ["Space", "GamepadButton0"],
},

// Every frame: draw the actions as
// buttons. With one switch, SuperAble
// lights them in turn (assist-view.ts).
const screen =
  a11y.input.getOnScreenActions();
if (screen) {
  drawButtons(
    screen.actions,
    screen.scanIndex
  );
}`,
    },
  },
  {
    id: "pointer-lock",
    title: "Mouse locked to look around",
    impact: "Eye-gaze and head-mouse users cannot use pointer lock.",
    fix: "Eye-gaze mode with dwell clicking",
    milestone: "3B",
    ready: {
      howTo: "In the Accessibility tab, turn on Eye-gaze mode, then Play.",
      isOn: (_config, a11y) => !a11y.input.isPointerLockAllowed(),
      code: `// Lock the mouse only when allowed.
if (a11y.input.isPointerLockAllowed()) {
  canvas.requestPointerLock();
}

// Game loop: the pointer near a screen
// edge turns the camera.
const look = a11y.input.getEdgeLook();
yaw -= look.x * TURN_SPEED * dt;
pitch += look.y * TURN_SPEED * dt;

// Resting on a button clicks it:
// SuperAble does it, the game shows
// the progress (assist-view.ts).
const dwell = a11y.input.getDwell();
if (dwell) {
  drawProgress(
    dwell.target,
    dwell.progress
  );
}`,
    },
  },
  {
    id: "flash",
    title: "White flash every 5 seconds",
    impact: "Can trigger seizures and migraines in photosensitive players.",
    fix: "Anti-flash filter (Photosensitivity preset)",
    milestone: "4",
    trigger: "flash",
  },
  {
    id: "shake",
    title: "Camera shake with each flash",
    impact: "Causes nausea for players with motion sensitivity.",
    fix: "Reduce motion",
    milestone: "4",
  },
  {
    id: "colour",
    title: "Red enemy on a green floor",
    impact: "Nearly invisible with red-green colour blindness.",
    fix: "Colour filters and high-contrast outlines",
    milestone: "4",
  },
];
