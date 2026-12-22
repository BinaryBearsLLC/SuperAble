import * as THREE from "three";
import { SuperAble } from "superable";
import { createAssistView } from "./assist-view";
import { mountBench } from "./bench";
import { mountControlsHint } from "./controls-hint";
import { createCueView } from "./cue-view";

// --- Three.js Scene Setup ---
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
// Soft shadows (since r182 PCFShadowMap is soft; PCFSoftShadowMap was removed).
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87b4d4);
scene.fog = new THREE.Fog(0x87b4d4, 25, 85);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 150);
camera.rotation.order = "YXZ";

// --- SuperAble integration: one instance holds the player's accessibility settings ---
const a11y = new SuperAble({ renderer, scene, camera, debug: true });
// The game draws its own captions and sound radar from SuperAble's cues (see cue-view.ts).
const drawCues = createCueView(a11y);
// The game's actions with their default keys and gamepad inputs: SuperAble applies the
// player's remapping, hold-to-toggle and anti-mashing choices, and the game asks it what is
// pressed. "game" actions work while playing, "menu" actions in front of the panel.
const game = { context: "game" };
a11y.input.defineActions({
  forward: {
    label: "Move forward",
    defaultKeys: ["KeyW", "GamepadAxis1-"],
    axis: { name: "moveZ", value: 1 },
    ...game,
  },
  back: {
    label: "Move back",
    defaultKeys: ["KeyS", "GamepadAxis1+"],
    axis: { name: "moveZ", value: -1 },
    onScreen: false,
    ...game,
  },
  left: {
    label: "Move left",
    defaultKeys: ["KeyA", "GamepadAxis0-"],
    axis: { name: "moveX", value: -1 },
    ...game,
  },
  right: {
    label: "Move right",
    defaultKeys: ["KeyD", "GamepadAxis0+"],
    axis: { name: "moveX", value: 1 },
    ...game,
  },
  // Hostile on purpose: sprinting needs the key held, pushing needs it mashed.
  sprint: {
    label: "Sprint",
    defaultKeys: ["ShiftLeft", "ShiftRight", "GamepadButton10"],
    supportsToggle: true,
    onScreen: false,
    ...game,
  },
  jump: { label: "Jump", defaultKeys: ["Space", "GamepadButton0"], ...game },
  push: {
    label: "Push the enemy back",
    defaultKeys: ["KeyE", "GamepadButton2"],
    supportsAntiMash: true,
    ...game,
  },
  // Looking around without a mouse: arrow keys, the right stick, or the head (webcam).
  lookLeft: {
    label: "Look left",
    defaultKeys: ["ArrowLeft", "GamepadAxis2-", "HeadYaw-"],
    axis: { name: "lookX", value: -1, look: true },
    onScreen: false,
    ...game,
  },
  lookRight: {
    label: "Look right",
    defaultKeys: ["ArrowRight", "GamepadAxis2+", "HeadYaw+"],
    axis: { name: "lookX", value: 1, look: true },
    onScreen: false,
    ...game,
  },
  lookUp: {
    label: "Look up",
    defaultKeys: ["ArrowUp", "GamepadAxis3-", "HeadPitch+"],
    axis: { name: "lookY", value: 1, look: true },
    onScreen: false,
    ...game,
  },
  lookDown: {
    label: "Look down",
    defaultKeys: ["ArrowDown", "GamepadAxis3+", "HeadPitch-"],
    axis: { name: "lookY", value: -1, look: true },
    onScreen: false,
    ...game,
  },
  menu: { label: "Back to the panel", defaultKeys: ["Escape", "GamepadButton9"], ...game },
  play: { label: "Play", defaultKeys: ["GamepadButton9"], context: "menu" },
});
// Gameplay keys only count while playing, never behind the panel (see setPlaying). While the
// panel is the menu in use, a gamepad and one-switch scanning work its controls.
a11y.input.setContext("menu");
a11y.input.setMenu(document.body);
mountControlsHint(a11y);
// The game's on-screen action buttons and dwell marker, for one-switch and eye-gaze players.
const drawAssist = createAssistView(a11y);

// --- Lighting ---
const ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
scene.add(ambientLight);

const sunLight = new THREE.DirectionalLight(0xffffff, 1.1);
sunLight.position.set(18, 30, 14);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
Object.assign(sunLight.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, far: 90 });
scene.add(sunLight);

// --- Green Floor with a 2 m grid (makes movement and game speed easy to read) ---
const ARENA_HALF_SIZE = 38;
const tile = document.createElement("canvas");
tile.width = tile.height = 128;
const tileCtx = tile.getContext("2d");
if (tileCtx) {
  tileCtx.fillStyle = "#3b7a3b";
  tileCtx.fillRect(0, 0, 128, 128);
  tileCtx.strokeStyle = "#4f914f";
  tileCtx.lineWidth = 4;
  tileCtx.strokeRect(0, 0, 128, 128);
}
const floorTexture = new THREE.CanvasTexture(tile);
floorTexture.colorSpace = THREE.SRGBColorSpace;
floorTexture.wrapS = floorTexture.wrapT = THREE.RepeatWrapping;
floorTexture.repeat.set(40, 40);
floorTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
const floorGeometry = new THREE.PlaneGeometry(80, 80);
const floorMaterial = new THREE.MeshStandardMaterial({ map: floorTexture, roughness: 0.9 });
const floor = new THREE.Mesh(floorGeometry, floorMaterial);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

// Simple perimeter pillars so spatial movement is clear
const pillarGeometry = new THREE.BoxGeometry(1.5, 4, 1.5);
const pillarMaterial = new THREE.MeshStandardMaterial({
  color: 0x5c6870,
  roughness: 0.8,
});
const pillarCoords: ReadonlyArray<[number, number]> = [
  [-18, -18],
  [18, -18],
  [-18, 18],
  [18, 18],
  [0, -24],
  [0, 24],
];
for (const [x, z] of pillarCoords) {
  const pillar = new THREE.Mesh(pillarGeometry, pillarMaterial);
  pillar.castShadow = true;
  pillar.position.set(x, 2, z);
  scene.add(pillar);
}

// --- Two alarm speakers, out of view to the left and right of the start position ---
const speakerMaterial = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.6 });
const speakerHeadMaterial = new THREE.MeshStandardMaterial({ color: 0xd9822b, roughness: 0.5 });
const speakers = [new THREE.Vector3(-18, 0, 6), new THREE.Vector3(14, 0, 6)].map((position) => {
  const speaker = new THREE.Group();
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 2.4, 16), speakerMaterial);
  post.position.y = 1.2;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.6, 20, 14), speakerHeadMaterial);
  head.position.y = 2.7;
  post.castShadow = true;
  head.castShadow = true;
  speaker.add(post, head);
  speaker.position.copy(position);
  scene.add(speaker);
  return speaker;
});

// --- Red Moving Enemy Cube (intentionally low colorblind contrast on green floor) ---
const enemyGeometry = new THREE.BoxGeometry(1.6, 1.6, 1.6);
const enemyMaterial = new THREE.MeshStandardMaterial({
  color: 0xb83838,
  roughness: 0.75,
});
const enemy = new THREE.Mesh(enemyGeometry, enemyMaterial);
enemy.castShadow = true;
enemy.position.set(0, 0.8, -10);
scene.add(enemy);

// --- Green exit gate on the green floor (intentionally low contrast) ---
const exitGate = new THREE.Mesh(
  new THREE.TorusGeometry(1.6, 0.2, 12, 40),
  new THREE.MeshStandardMaterial({ color: 0x4a8a4a, roughness: 0.8 })
);
exitGate.castShadow = true;
exitGate.position.set(8, 1.8, -14);
scene.add(exitGate);

// SuperAble integration: the game tells SuperAble what matters in the scene. With the player's
// outlines setting on, these get a line around them, in a colour per role.
a11y.visual.tag(enemy, "enemy");
a11y.visual.tag(exitGate, "goal");

// --- Player State (the controls are the actions defined above; Pointer Lock mouse look) ---
const EYE_HEIGHT = 1.7;
const WALK_SPEED = 5.5;
const SPRINT_SPEED = 11.0;
const JUMP_VELOCITY = 7.5;
const GRAVITY = 20.0;
const MOUSE_SENSITIVITY = 0.0022;
/** Camera turn speed with keys, a stick or the screen edges (radians per second). */
const TURN_SPEED = 1.8;
const MAX_PITCH = Math.PI / 2 - 0.05;

// Start a little left of centre, so the arena sits right of the demo panel.
const playerPosition = new THREE.Vector3(-4, EYE_HEIGHT, 10);
let velocityY = 0;
let isGrounded = true;
let yaw = 0;
// Look slightly down, so the whole arena floor is in view.
let pitch = -0.12;

/** What each physical key types on the player's keyboard layout (Chrome and Edge only). */
type KeyboardLayoutMap = { get(code: string): string | undefined };
let layoutMap: KeyboardLayoutMap | null = null;
const keyboardApi = (
  navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<KeyboardLayoutMap> } }
).keyboard;
void keyboardApi?.getLayoutMap?.().then(
  (map) => {
    layoutMap = map;
  },
  () => undefined
);

/**
 * Alt + the key labelled A on the player's keyboard (QWERTY, AZERTY, QWERTZ...): the letter
 * typed decides, not the key's position. Where Alt turns letters into symbols (macOS Option:
 * "å"), the layout map tells which key types "a"; without one, the QWERTY position is used.
 */
function isSettingsShortcut(event: KeyboardEvent): boolean {
  if (!event.altKey || event.ctrlKey || event.metaKey) {
    return false;
  }
  if (/^[a-z]$/i.test(event.key)) {
    return event.key.toLowerCase() === "a";
  }
  return layoutMap ? layoutMap.get(event.code) === "a" : event.code === "KeyA";
}

window.addEventListener("keydown", (event) => {
  ensureAudioContext();
  // This game's shortcut for its accessibility settings (the game picks the key, not SuperAble).
  if (isSettingsShortcut(event)) {
    event.preventDefault();
    openAccessibilitySettings();
    return;
  }
  // Test hotkeys: trigger a hostile event now instead of waiting for its timer.
  if (!event.repeat && event.code === "KeyF") {
    flashNow();
  } else if (!event.repeat && event.code === "KeyB") {
    beepNow();
  }
});

const sprintHudEl = document.getElementById("hud-sprint");
const pushHudEl = document.getElementById("hud-push");
const pushFillEl = document.getElementById("push-fill");

// Push mechanic: each press fills the bar, which drains all the time.
const PUSH_PER_PRESS = 0.12;
const PUSH_DRAIN_PER_SECOND = 0.3;
const PUSHED_SECONDS = 4;
const PUSH_DISTANCE = 16;
let pushCharge = 0;
let pushedFor = 0;
let pushBack = 0;
const playButton = document.getElementById("play");
const showPanelButton = document.getElementById("show-panel");

const canvas = renderer.domElement;
// The canvas can hold keyboard focus, so game keys are never typed into a panel button.
canvas.tabIndex = -1;
let playing = false;

/** Starts or stops the game. `focus` false leaves keyboard focus to the caller. */
function setPlaying(next: boolean, focus = true): void {
  if (playing === next) {
    return;
  }
  playing = next;
  document.body.classList.toggle("is-playing", playing);
  // SuperAble integration: gameplay actions count only while playing.
  a11y.input.setContext(playing ? "game" : "menu");
  a11y.input.setMenu(playing ? null : document.body);
  if (playing) {
    canvas.focus({ preventScroll: true });
    return;
  }
  if (document.pointerLockElement === canvas) {
    document.exitPointerLock();
  }
  if (focus) {
    // Back from playing: give keyboard users a place to continue.
    const panelHidden = document.body.classList.contains("panel-hidden");
    (panelHidden ? showPanelButton : playButton)?.focus({ preventScroll: true });
  }
}

function play(): void {
  ensureAudioContext();
  setPlaying(true);
  // SuperAble integration: eye-gaze players need the pointer free (see getEdgeLook below).
  if (a11y.input.isPointerLockAllowed()) {
    // Refused without a click or key press (e.g. started from a gamepad): the game still
    // plays, with the arrow keys or the right stick to look around.
    void Promise.resolve(canvas.requestPointerLock()).catch(() => undefined);
  }
}

function openAccessibilitySettings(): void {
  setPlaying(false, false);
  bench.showSettings();
}

playButton?.addEventListener("click", play);
// Playing without the mouse locked (gamepad start): a click on the game locks it.
canvas.addEventListener("click", () => {
  if (playing && a11y.input.isPointerLockAllowed() && document.pointerLockElement !== canvas) {
    void Promise.resolve(canvas.requestPointerLock()).catch(() => undefined);
  }
});

// Esc frees the mouse (the browser does that): back to the panel.
let mouseLocked = false;
document.addEventListener("pointerlockchange", () => {
  const wasLocked = mouseLocked;
  mouseLocked = document.pointerLockElement === canvas;
  if (wasLocked && !mouseLocked) {
    setPlaying(false);
  }
});

function turn(yawChange: number, pitchChange: number): void {
  yaw += yawChange;
  pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch + pitchChange));
}

document.addEventListener("mousemove", (event) => {
  if (document.pointerLockElement !== canvas) {
    return;
  }
  // SuperAble integration: the player's sensitivity also scales the mouse.
  const speed = MOUSE_SENSITIVITY * a11y.getConfig().input.sensitivity;
  turn(-event.movementX * speed, -event.movementY * speed);
});

// SuperAble integration: in eye-gaze mode the game makes its buttons bigger (its own style).
const applyPointerMode = (): void => {
  const gaze = !a11y.input.isPointerLockAllowed();
  document.body.classList.toggle("gaze-mode", gaze);
  if (gaze && document.pointerLockElement === canvas) {
    document.exitPointerLock();
  }
};
applyPointerMode();
a11y.subscribe(applyPointerMode);

// --- Hostile Audio: a beep from one of the speakers every 4 seconds ---
let audioCtx: AudioContext | null = null;

function ensureAudioContext(): void {
  if (!audioCtx) {
    audioCtx = new AudioContext();
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume();
  }
}

// Browsers allow sound only after the first click or key press on the page.
window.addEventListener("pointerdown", ensureAudioContext);

function beepNow(): void {
  ensureAudioContext();
  playBeep();
}

const cuePosition = new THREE.Vector3();

function playBeep(): void {
  const index = Math.random() < 0.5 ? 0 : 1;
  const speaker = speakers[index]!;

  // SuperAble integration: report the sound (even if the browser still blocks audio).
  // `source` tells the two speakers apart, and says where the sound comes from.
  a11y.audio.emitCue({ label: "Beep", source: speaker, category: "danger" });

  if (!audioCtx || audioCtx.state !== "running") {
    return;
  }
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const panner = audioCtx.createStereoPanner();
  const gain = audioCtx.createGain();

  // Hostile on purpose: the only hint of the speaker's direction is stereo panning.
  const local = speaker.getWorldPosition(cuePosition).applyMatrix4(camera.matrixWorldInverse);
  const pan = THREE.MathUtils.clamp(local.x / Math.max(1, Math.hypot(local.x, local.z)), -1, 1);
  // SuperAble integration: play it at the player's volume.
  const volume = Math.max(0.0001, 0.25 * a11y.audio.getGain("sfx"));

  osc.type = "sine";
  osc.frequency.setValueAtTime(index === 0 ? 620 : 840, now);
  panner.pan.setValueAtTime(pan, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

  osc.connect(panner);
  panner.connect(gain);
  gain.connect(audioCtx.destination);

  osc.start(now);
  osc.stop(now + 0.24);
}

// --- Hostile Visuals: Brief White Flash + Camera Shake every 5 seconds ---
const FLASH_SHAKE_INTERVAL = 5.0;
const FLASH_DURATION = 0.35;
const SHAKE_DURATION = 0.45;
const BEEP_INTERVAL = 4.0;

let flashShakeTimer = 0;
let flashRemaining = 0;
let shakeRemaining = 0;
let beepTimer = 0;
let gameTime = 0;
/** The flash and the beeps fire on their own timers (the demo panel can turn this off). */
let autoEvents = true;

// The flash is part of the 3D picture, as an explosion or lightning is in a real game: a white
// plane right in front of the camera. SuperAble's flash limiter works on what the game draws
// with WebGL, so it could not soften an HTML element on top of the canvas.
const flashPlane = new THREE.Mesh(
  new THREE.PlaneGeometry(4, 4),
  new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthTest: false,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  })
);
flashPlane.position.z = -0.5;
flashPlane.renderOrder = 999;
flashPlane.frustumCulled = false;
flashPlane.visible = false;
camera.add(flashPlane);
// The camera's children are drawn only when the camera is in the scene.
scene.add(camera);

function flashNow(): void {
  flashRemaining = FLASH_DURATION;
  shakeRemaining = SHAKE_DURATION;
}

// --- Resize Handling ---
window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Main Loop ---
// THREE.Timer replaces the deprecated THREE.Clock (r183).
const timer = new THREE.Timer();
// Uses the Page Visibility API: time the tab spent hidden is not one huge frame.
timer.connect(document);
const forward = new THREE.Vector3();
const right = new THREE.Vector3();
const moveDir = new THREE.Vector3();

function animate(timestamp?: number): void {
  requestAnimationFrame(animate);

  timer.update(timestamp);
  const rawDelta = Math.min(timer.getDelta(), 0.05);
  // Game time: slowed down or stopped by the player's speed and pause settings.
  const delta = a11y.pace.getDelta(rawDelta);
  gameTime += delta;

  // SuperAble integration: start and stop from any device (gamepad Start, on-screen button).
  if (a11y.input.isTriggered("play")) {
    play();
  } else if (a11y.input.isTriggered("menu")) {
    setPlaying(false);
  }

  // SuperAble integration: look around with keys or a stick, or (eye-gaze mode) by moving
  // the pointer to the edges of the screen. Real time, so slow motion never slows the camera.
  const edgeLook = a11y.input.getEdgeLook();
  turn(
    -(a11y.input.getAxis("lookX") + edgeLook.x) * TURN_SPEED * rawDelta,
    (a11y.input.getAxis("lookY") + edgeLook.y) * TURN_SPEED * rawDelta
  );

  // Update player horizontal movement
  forward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  right.set(Math.cos(yaw), 0, -Math.sin(yaw));
  moveDir.set(0, 0, 0);

  // SuperAble integration: ask for actions, not keys.
  moveDir.addScaledVector(forward, a11y.input.getAxis("moveZ"));
  moveDir.addScaledVector(right, a11y.input.getAxis("moveX"));
  const isSprinting = a11y.input.isActive("sprint");
  sprintHudEl?.classList.toggle("is-on", isSprinting);

  if (moveDir.lengthSq() > 0) {
    // A stick pushed halfway walks at half speed; diagonals are not faster.
    moveDir.clampLength(0, 1);
    const speed = isSprinting ? SPRINT_SPEED : WALK_SPEED;
    playerPosition.addScaledVector(moveDir, speed * delta);
    playerPosition.x = Math.max(-ARENA_HALF_SIZE, Math.min(ARENA_HALF_SIZE, playerPosition.x));
    playerPosition.z = Math.max(-ARENA_HALF_SIZE, Math.min(ARENA_HALF_SIZE, playerPosition.z));
  }

  // Update jump & gravity
  if (a11y.input.isActive("jump") && isGrounded) {
    velocityY = JUMP_VELOCITY;
    isGrounded = false;
  }

  velocityY -= GRAVITY * delta;
  playerPosition.y += velocityY * delta;

  if (playerPosition.y <= EYE_HEIGHT) {
    playerPosition.y = EYE_HEIGHT;
    velocityY = 0;
    isGrounded = true;
  }

  // Hostile on purpose: pushing the enemy back takes rapid presses (the bar drains fast).
  // On a slow computer several presses can fall into one frame: each of them counts.
  while (a11y.input.isTriggered("push")) {
    pushCharge += PUSH_PER_PRESS;
  }
  if (pushCharge >= 1) {
    pushCharge = 0;
    pushedFor = PUSHED_SECONDS;
  }
  pushCharge = Math.max(0, pushCharge - PUSH_DRAIN_PER_SECOND * delta);
  pushedFor = Math.max(0, pushedFor - delta);
  pushBack += ((pushedFor > 0 ? PUSH_DISTANCE : 0) - pushBack) * Math.min(1, delta * 6);
  if (pushFillEl) {
    pushFillEl.style.width = `${Math.round(Math.min(1, pushCharge) * 100)}%`;
  }
  pushHudEl?.classList.toggle("is-on", pushedFor > 0);

  // Move red enemy cube along a patrolling path across the green floor
  enemy.position.x = Math.sin(gameTime * 0.9) * 11;
  enemy.position.z = -6 - pushBack + Math.sin(gameTime * 1.8) * 5;
  enemy.rotation.y += delta * 1.4;

  // Periodic white screen flash + camera shake (every 5 seconds)
  flashShakeTimer += autoEvents ? delta : 0;
  if (flashShakeTimer >= FLASH_SHAKE_INTERVAL) {
    flashShakeTimer -= FLASH_SHAKE_INTERVAL;
    flashNow();
  }

  // Effects fade in real time, so pausing never freezes a flash or a shake on screen.
  flashRemaining = Math.max(0, flashRemaining - rawDelta);
  flashPlane.material.opacity = (flashRemaining / FLASH_DURATION) * 0.9;
  flashPlane.visible = flashPlane.material.opacity > 0;

  let shakeX = 0;
  let shakeY = 0;
  let shakeRoll = 0;
  if (shakeRemaining > 0) {
    shakeRemaining = Math.max(0, shakeRemaining - rawDelta);
    // SuperAble integration: no camera shake for players who asked for less motion, in the
    // game's settings or in their operating system.
    if (!a11y.visual.shouldReduceMotion()) {
      const intensity = (shakeRemaining / SHAKE_DURATION) * 0.35;
      shakeX = (Math.random() - 0.5) * 2 * intensity;
      shakeY = (Math.random() - 0.5) * 2 * intensity;
      shakeRoll = (Math.random() - 0.5) * 2 * intensity * 0.25;
    }
  }

  // Periodic directional Web Audio beep (every 4 seconds)
  beepTimer += autoEvents ? delta : 0;
  if (beepTimer >= BEEP_INTERVAL) {
    beepTimer -= BEEP_INTERVAL;
    playBeep();
  }

  // Apply camera transform
  camera.position.set(playerPosition.x + shakeX, playerPosition.y + shakeY, playerPosition.z);
  camera.rotation.set(pitch, yaw, shakeRoll);

  // SuperAble integration: draws the frame with the player's visual settings. While they are
  // all off, it is the same as renderer.render(scene, camera).
  a11y.render();
  // SuperAble integration: draw the active sound cues, after the camera has moved.
  drawCues();
  drawAssist();
}

// Demo panel: the hostile problems, the game's accessibility settings and the integration code.
const bench = mountBench(a11y, {
  flash: flashNow,
  beep: beepNow,
  setAutoEvents: (on) => {
    autoEvents = on;
  },
});

animate();
