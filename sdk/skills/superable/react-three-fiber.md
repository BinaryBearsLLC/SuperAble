# SuperAble with React Three Fiber

What is different from [SKILL.md](./SKILL.md): where things are called. Copy [a11yBridge.ts](./a11yBridge.ts) first: the `a11y` in it exists before React renders anything, so menus outside `<Canvas>` and objects inside it can use it in any order.

## Drawing and time

One component inside `<Canvas>`, after everything else:

```tsx
import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect } from "react";
import { a11y } from "./a11yBridge";

export function AccessibleFrame() {
  const { gl, scene, camera } = useThree();
  useLayoutEffect(() => {
    a11y.attach({ renderer: gl, scene, camera });
  }, [gl, scene, camera]);
  // A priority above 0 takes over the drawing from React Three Fiber.
  useFrame(() => a11y.render(), 1);
  return null;
}
```

With `<EffectComposer>` of `@react-three/postprocessing`, which draws at priority 1, the last line becomes `useFrame(() => a11y.visual.applyToCanvas(), 2)`. Full-screen flashes are drawn in the same place, just before `applyToCanvas()`, from a scene of their own ([step 4](./SKILL.md#4-objects-motion-flashes)).

The game world, in every `useFrame` that moves something:

```tsx
useFrame((_, rawDelta) => {
  const dt = a11y.pace.getDelta(Math.min(rawDelta, 0.05));
  mesh.current.position.x += a11y.input.getAxis("moveX") * SPEED * dt;
});
```

- `isTriggered()` says yes once per press, to the first component that asks: read each action in one place.
- A physics component with a loop of its own does not know about `dt`: stop its loop and step the world yourself, as in [step 2](./SKILL.md#2-time-pause-and-volume).
- `frameloop="demand"`: call `invalidate()` after every settings change, and for a second more while the flash limiter is on.
- `<PointerLockControls>` only while `isPointerLockAllowed()`. Replace drei's `<KeyboardControls>` with actions.

## Hooks

```tsx
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { VisualTagRole } from "superable";
import type { Object3D } from "three";
import { a11y } from "./a11yBridge";

const subscribe = (onChange: () => void) => a11y.subscribe(onChange);

/** The settings; the component renders again when one changes. */
export const useSettings = () => useSyncExternalStore(subscribe, () => a11y.getConfig());
/** The actions with the player's keys: for the controls list and "Press E". */
export const useActions = () => useSyncExternalStore(subscribe, () => a11y.input.getActions());
/** The state of webcam head-tracking. */
export const useHead = () => useSyncExternalStore(subscribe, () => a11y.input.getHeadTracking());

/** Tags an object while it is mounted: `<group ref={useTag("enemy")}>`. */
export function useTag<T extends Object3D>(role: VisualTagRole) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const object = ref.current;
    if (!object) return;
    a11y.visual.tag(object, role);
    return () => a11y.visual.untag(object);
  }, [role]);
  return ref;
}

const openMenus: Element[] = [];

/**
 * A menu that gamepads and one switch can work while it is mounted: `<div ref={useMenu()}>`. It
 * takes the place of `showScreen()` of the bridge: remove that one, and call
 * `a11y.input.setContext()` where the game's state changes ("game", "paused", "menu").
 */
export function useMenu<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    openMenus.push(menu);
    a11y.input.setMenu(menu);
    return () => {
      openMenus.splice(openMenus.indexOf(menu), 1);
      a11y.input.setMenu(openMenus.at(-1) ?? null);
    };
  }, []);
  return ref;
}

/** What SuperAble says every frame (captions, radar, action buttons): renders when it changes. */
export function useLive<T>(read: () => T): T {
  const latest = useRef(read);
  const [value, setValue] = useState(read);
  useEffect(() => {
    latest.current = read;
  });
  useEffect(() => {
    let shown = "";
    let frame = requestAnimationFrame(function tick() {
      frame = requestAnimationFrame(tick);
      const next = latest.current();
      const text = JSON.stringify(next);
      if (text !== shown) {
        shown = text;
        setValue(next);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return value;
}
```

Outside `<Canvas>`, in the game's own style:

```tsx
export function Captions() {
  const cues = useLive(() =>
    a11y.audio
      .getCues()
      .filter((cue) => cue.caption)
      .map(({ id, speaker, label, direction }) => ({ id, speaker, label, at: direction?.word }))
  );
  return (
    <ul className="captions">
      {cues.map(({ id, speaker, label, at }) => (
        <li key={id}>
          {speaker && <b>{speaker}: </b>}
          {label} {at && <small>{at}</small>}
        </li>
      ))}
    </ul>
  );
}

export function ActionBar() {
  const actions = useLive(() => {
    const screen = a11y.input.getOnScreenActions();
    return screen?.actions.map(({ id, label }, index) => ({
      id,
      label,
      lit: index === screen.scanIndex,
      on: a11y.input.isActive(id),
    }));
  });
  if (!actions?.length) return null;
  return (
    <div className="action-bar" role="group" aria-label="Game actions">
      {actions.map(({ id, label, lit, on }) => (
        <button
          key={id}
          type="button"
          className={lit ? "is-lit" : ""}
          aria-pressed={on}
          onClick={() => a11y.input.activate(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
```

Radar markers move with the camera every frame: set their `style.transform` through a ref in a `requestAnimationFrame` loop, instead of rendering them again.
