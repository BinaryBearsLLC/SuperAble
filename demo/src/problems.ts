import type { A11yConfig, DeepReadonly } from "superable";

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
    /** True while the player's settings remove the problem. */
    isOn(config: DeepReadonly<A11yConfig>): boolean;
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
  {
    id: "hold",
    title: "Hold Shift to sprint",
    impact: "Holding a key is hard with one hand or limited strength.",
    fix: "Hold-to-toggle (One hand preset)",
    milestone: "3A",
  },
  {
    id: "pointer-lock",
    title: "Mouse locked to look around",
    impact: "Eye-gaze and head-mouse users cannot use pointer lock.",
    fix: "Eye-gaze mode with dwell clicking",
    milestone: "3B",
  },
];
