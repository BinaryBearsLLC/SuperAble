import * as THREE from "three";
import { SuperAble } from "superable";
import { mountBench } from "./bench";

// --- Three.js Scene Setup ---
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87b4d4);
scene.fog = new THREE.Fog(0x87b4d4, 25, 85);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 150);
camera.rotation.order = "YXZ";

// --- SuperAble integration: this line is all the game needs ---
const a11y = new SuperAble({ renderer, scene, camera, debug: true });

// --- Lighting ---
const ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
scene.add(ambientLight);

const sunLight = new THREE.DirectionalLight(0xffffff, 1.1);
sunLight.position.set(18, 30, 14);
scene.add(sunLight);

// --- Green Floor ---
const ARENA_HALF_SIZE = 38;
const floorGeometry = new THREE.PlaneGeometry(80, 80);
const floorMaterial = new THREE.MeshStandardMaterial({
  color: 0x3b7a3b,
  roughness: 0.9,
});
const floor = new THREE.Mesh(floorGeometry, floorMaterial);
floor.rotation.x = -Math.PI / 2;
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
  pillar.position.set(x, 2, z);
  scene.add(pillar);
}

// --- Red Moving Enemy Cube (intentionally low colorblind contrast on green floor) ---
const enemyGeometry = new THREE.BoxGeometry(1.6, 1.6, 1.6);
const enemyMaterial = new THREE.MeshStandardMaterial({
  color: 0xb83838,
  roughness: 0.75,
});
const enemy = new THREE.Mesh(enemyGeometry, enemyMaterial);
enemy.position.set(0, 0.8, -10);
scene.add(enemy);

// --- Player State & Controls (WASD, Hold Shift to sprint, Space to jump, Pointer Lock mouse look) ---
const EYE_HEIGHT = 1.7;
const WALK_SPEED = 5.5;
const SPRINT_SPEED = 11.0;
const JUMP_VELOCITY = 7.5;
const GRAVITY = 20.0;
const MOUSE_SENSITIVITY = 0.0022;

const playerPosition = new THREE.Vector3(0, EYE_HEIGHT, 10);
let velocityY = 0;
let isGrounded = true;
let yaw = 0;
let pitch = 0;

const keys = new Set<string>();

window.addEventListener("keydown", (event) => {
  keys.add(event.code);
  ensureAudioContext();
  // Test hotkeys: trigger a hostile event now instead of waiting for its timer.
  if (!event.repeat && event.code === "KeyF") {
    flashNow();
  } else if (!event.repeat && event.code === "KeyB") {
    beepNow();
  }
});

window.addEventListener("keyup", (event) => {
  keys.delete(event.code);
});

// Key releases are not delivered while the tab is unfocused: forget held keys.
window.addEventListener("blur", () => {
  keys.clear();
});

const flashOverlayEl = document.getElementById("flash-overlay");
const playButton = document.getElementById("play");

function requestPointerLock(): void {
  ensureAudioContext();
  // Rejects when the lock is refused (e.g. clicking again right after Esc): nothing to do.
  void Promise.resolve(renderer.domElement.requestPointerLock()).catch(() => undefined);
}

playButton?.addEventListener("click", requestPointerLock);

// Pause screen: visible whenever the mouse is not locked to the game.
document.addEventListener("pointerlockchange", () => {
  const playing = document.pointerLockElement === renderer.domElement;
  document.body.classList.toggle("is-playing", playing);
  // Offer "Play" to keyboard users, unless the SuperAble menu took focus.
  if (!playing && !a11y.isMenuOpen()) {
    playButton?.focus({ preventScroll: true });
  }
});

document.addEventListener("mousemove", (event) => {
  if (document.pointerLockElement !== renderer.domElement) {
    return;
  }
  yaw -= event.movementX * MOUSE_SENSITIVITY;
  pitch -= event.movementY * MOUSE_SENSITIVITY;
  const maxPitch = Math.PI / 2 - 0.05;
  pitch = Math.max(-maxPitch, Math.min(maxPitch, pitch));
});

// --- Hostile Audio: Directional Web Audio Beep (Left or Right every 4 seconds) ---
let audioCtx: AudioContext | null = null;

function ensureAudioContext(): void {
  if (!audioCtx) {
    audioCtx = new AudioContext();
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume();
  }
}

function beepNow(): void {
  ensureAudioContext();
  if (audioCtx?.state === "running") {
    playDirectionalBeep();
  } else {
    void audioCtx?.resume().then(playDirectionalBeep);
  }
}

function playDirectionalBeep(): void {
  if (!audioCtx || audioCtx.state !== "running") {
    return;
  }

  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const panner = audioCtx.createStereoPanner();
  const gain = audioCtx.createGain();

  const pan = Math.random() < 0.5 ? -1 : 1;
  // Tell SuperAble where the sound comes from: 8 m to the player's left or right.
  const source = playerPosition
    .clone()
    .addScaledVector(right.set(Math.cos(yaw), 0, -Math.sin(yaw)), pan * 8);
  a11y.audio.emitCue({ label: "Beep", position: source, category: "danger" });
  const volume = Math.max(0.0001, 0.25 * a11y.audio.getGain("sfx"));

  osc.type = "sine";
  osc.frequency.setValueAtTime(pan < 0 ? 620 : 840, now);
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
const clock = new THREE.Clock();
const forward = new THREE.Vector3();
const right = new THREE.Vector3();
const moveDir = new THREE.Vector3();

function animate(): void {
  requestAnimationFrame(animate);

  const rawDelta = Math.min(clock.getDelta(), 0.05);
  // Game time: slowed down or stopped by the player's speed and pause settings.
  const delta = a11y.pace.getDelta(rawDelta);
  gameTime += delta;

  // Update player horizontal movement
  forward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  right.set(Math.cos(yaw), 0, -Math.sin(yaw));
  moveDir.set(0, 0, 0);

  if (keys.has("KeyW")) moveDir.add(forward);
  if (keys.has("KeyS")) moveDir.sub(forward);
  if (keys.has("KeyD")) moveDir.add(right);
  if (keys.has("KeyA")) moveDir.sub(right);

  if (moveDir.lengthSq() > 0) {
    moveDir.normalize();
    const isSprinting = keys.has("ShiftLeft") || keys.has("ShiftRight");
    const speed = isSprinting ? SPRINT_SPEED : WALK_SPEED;
    playerPosition.addScaledVector(moveDir, speed * delta);
    playerPosition.x = Math.max(-ARENA_HALF_SIZE, Math.min(ARENA_HALF_SIZE, playerPosition.x));
    playerPosition.z = Math.max(-ARENA_HALF_SIZE, Math.min(ARENA_HALF_SIZE, playerPosition.z));
  }

  // Update jump & gravity
  if (keys.has("Space") && isGrounded) {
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

  // Move red enemy cube along a patrolling path across the green floor
  enemy.position.x = Math.sin(gameTime * 0.9) * 11;
  enemy.position.z = -6 + Math.sin(gameTime * 1.8) * 5;
  enemy.rotation.y += delta * 1.4;

  // Periodic white screen flash + camera shake (every 5 seconds)
  flashShakeTimer += delta;
  if (flashShakeTimer >= FLASH_SHAKE_INTERVAL) {
    flashShakeTimer -= FLASH_SHAKE_INTERVAL;
    flashNow();
  }

  // Effects fade in real time, so pausing never freezes a flash or a shake on screen.
  if (flashRemaining > 0) {
    flashRemaining = Math.max(0, flashRemaining - rawDelta);
    const flashOpacity = (flashRemaining / FLASH_DURATION) * 0.9;
    if (flashOverlayEl) {
      flashOverlayEl.style.opacity = flashOpacity.toFixed(3);
    }
  } else if (flashOverlayEl && flashOverlayEl.style.opacity !== "0") {
    flashOverlayEl.style.opacity = "0";
  }

  let shakeX = 0;
  let shakeY = 0;
  let shakeRoll = 0;
  if (shakeRemaining > 0) {
    shakeRemaining = Math.max(0, shakeRemaining - rawDelta);
    const intensity = (shakeRemaining / SHAKE_DURATION) * 0.35;
    shakeX = (Math.random() - 0.5) * 2 * intensity;
    shakeY = (Math.random() - 0.5) * 2 * intensity;
    shakeRoll = (Math.random() - 0.5) * 2 * intensity * 0.25;
  }

  // Periodic directional Web Audio beep (every 4 seconds)
  beepTimer += delta;
  if (beepTimer >= BEEP_INTERVAL) {
    beepTimer -= BEEP_INTERVAL;
    playDirectionalBeep();
  }

  // Apply camera transform
  camera.position.set(playerPosition.x + shakeX, playerPosition.y + shakeY, playerPosition.z);
  camera.rotation.set(pitch, yaw, shakeRoll);

  renderer.render(scene, camera);
}

animate();

// Test bench on the pause screen (reads SuperAble settings; never changes the game).
mountBench(a11y, { flash: flashNow, beep: beepNow });
