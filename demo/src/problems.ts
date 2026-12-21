/** The accessibility problems built into the hostile scene, and what will remove each one. */
export interface Problem {
  title: string;
  /** Who is affected and how. */
  impact: string;
  /** The SuperAble feature that removes it. */
  fix: string;
  /** Roadmap milestone that ships the fix. */
  milestone: string;
  /** The fix is in this build: try it from the Accessibility menu. */
  ready?: boolean;
  /** Optional button that triggers the problem on demand. */
  trigger?: "flash" | "beep";
}

export const PROBLEMS: ReadonlyArray<Problem> = [
  {
    title: "White flash every 5 seconds",
    impact: "Can trigger seizures and migraines in photosensitive players.",
    fix: "Anti-flash filter (Photosensitivity preset)",
    milestone: "4",
    trigger: "flash",
  },
  {
    title: "Camera shake with each flash",
    impact: "Causes nausea for players with motion sensitivity.",
    fix: "Reduce motion",
    milestone: "4",
  },
  {
    title: "Red enemy on a green floor",
    impact: "Nearly invisible with red-green colour blindness.",
    fix: "Colour filters and high-contrast outlines",
    milestone: "4",
  },
  {
    title: "Beeps from the left or right",
    impact: "Deaf and hard-of-hearing players miss the direction cue.",
    fix: "Captions and sound radar (No sound preset)",
    milestone: "2",
    ready: true,
    trigger: "beep",
  },
  {
    title: "Fast-moving enemy",
    impact: "Hard to follow with slower reactions or limited motor control.",
    fix: "Game speed and pause (Game section of the menu)",
    milestone: "2",
    ready: true,
  },
  {
    title: "Hold Shift to sprint",
    impact: "Holding a key is hard with one hand or limited strength.",
    fix: "Hold-to-toggle (One hand preset)",
    milestone: "3A",
  },
  {
    title: "Mouse locked to look around",
    impact: "Eye-gaze and head-mouse users cannot use pointer lock.",
    fix: "Eye-gaze mode with dwell clicking",
    milestone: "3B",
  },
];
