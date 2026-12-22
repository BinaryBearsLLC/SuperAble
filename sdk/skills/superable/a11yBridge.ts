/**
 * The only file of the game that imports SuperAble: every other file imports from here. Copy it,
 * then change it to fit the game.
 */
import { SuperAble } from "superable";

/**
 * SuperAble for the whole game. It exists from the moment this file is loaded, before there is
 * anything to draw: menus can show the settings, objects can be tagged and keys can be read at
 * any time. Where the game makes its renderer: `a11y.attach({ renderer, scene, camera })`.
 */
export const a11y = new SuperAble();

/**
 * The game's actions. SuperAble listens to the keys, mouse buttons and gamepads named here;
 * remove the game's own handling of the same ones. With an empty list it listens to nothing.
 */
a11y.input.defineActions({
  // jump: { label: "Jump", defaultKeys: ["Space", "GamepadButton0"], context: "game" },
});

/**
 * Call it each time another screen comes up. While playing: `showScreen("game")`. In front of a
 * menu: `showScreen("menu", element)`, where the element holds the menu's buttons and sliders,
 * so that players with a gamepad or a single switch can work it.
 */
export function showScreen(context: string, menu: Element | null = null): void {
  a11y.input.setContext(context);
  a11y.input.setMenu(menu);
}

/**
 * Runs now and after every change of the settings: for volumes, text size, font, and the
 * controls of the settings screen. Returns a function that stops it.
 */
export function onSettingsChange(apply: () => void): () => void {
  apply();
  return a11y.subscribe(apply);
}
