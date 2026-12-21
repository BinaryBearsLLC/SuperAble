import type { Camera, Scene, WebGLRenderer } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SuperAble } from "../../src/index.js";
import type { SuperAbleOptions } from "../../src/index.js";

const instances: SuperAble[] = [];

function createSdk(options: Partial<SuperAbleOptions> = {}): SuperAble {
  const sdk = new SuperAble({
    renderer: {} as WebGLRenderer,
    scene: {} as Scene,
    camera: {} as Camera,
    ...options,
  });
  instances.push(sdk);
  return sdk;
}

function overlays(): NodeListOf<HTMLElement> {
  return document.querySelectorAll<HTMLElement>("[data-superable-ui]");
}

function trigger(): HTMLButtonElement {
  return overlays()[0]!.shadowRoot!.querySelector<HTMLButtonElement>(".sa-trigger")!;
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  for (const sdk of instances.splice(0)) {
    sdk.dispose();
  }
});

describe("lifecycle", () => {
  it("mounts one overlay in document.body and removes it on dispose", () => {
    const sdk = createSdk();
    expect(overlays()).toHaveLength(1);
    expect(overlays()[0]!.parentElement).toBe(document.body);

    sdk.dispose();
    sdk.dispose();

    expect(overlays()).toHaveLength(0);
  });

  it("mounts into a custom container", () => {
    const container = document.createElement("section");
    document.body.appendChild(container);

    createSdk({ container });

    expect(overlays()[0]!.parentElement).toBe(container);
    container.remove();
  });

  it("is silent by default and logs only with debug: true", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

    createSdk().dispose();
    expect(info).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();

    createSdk({ debug: true });
    expect(info).toHaveBeenCalledWith("[SuperAble] SDK initialized");
  });

  it("keeps a single active instance", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const first = createSdk();

    const second = createSdk();

    expect(warn).toHaveBeenCalledOnce();
    expect(overlays()).toHaveLength(1);
    first.openMenu();
    expect(first.isMenuOpen()).toBe(false);
    second.openMenu();
    expect(second.isMenuOpen()).toBe(true);
  });
});

describe("settings API", () => {
  it("reads, updates, resets and notifies", () => {
    const sdk = createSdk();
    const listener = vi.fn();
    sdk.subscribe(listener);

    sdk.updateConfig({ ui: { uiScale: 1.5 } });
    expect(sdk.getConfig().ui.uiScale).toBe(1.5);

    sdk.togglePreset("noAudio");
    expect(sdk.getConfig().paceAudio.captionsEnabled).toBe(true);

    sdk.resetConfig();
    expect(sdk.getConfig().ui.uiScale).toBe(1);
    expect(listener).toHaveBeenCalledTimes(3);
  });
});

describe("menu", () => {
  it("opens and closes through the API", () => {
    const sdk = createSdk();

    sdk.toggleMenu();
    expect(sdk.isMenuOpen()).toBe(true);
    expect(trigger().getAttribute("aria-expanded")).toBe("true");

    sdk.closeMenu();
    expect(sdk.isMenuOpen()).toBe(false);
  });

  it("announces the default shortcut and lets the host disable it", () => {
    const sdk = createSdk();
    expect(trigger().getAttribute("aria-keyshortcuts")).toBe("Alt+A");
    sdk.dispose();

    createSdk({ menuShortcut: false });
    expect(trigger().hasAttribute("aria-keyshortcuts")).toBe(false);
  });

  it("reflects settings changes in the overlay", () => {
    const sdk = createSdk();
    const root = overlays()[0]!.shadowRoot!.querySelector<HTMLElement>(".sa-root")!;

    sdk.updateConfig({ ui: { menuPosition: "top-left", readableFont: true } });

    expect(root.classList.contains("pos-top-left")).toBe(true);
    expect(root.classList.contains("pos-bottom-right")).toBe(false);
    expect(root.classList.contains("sa-readable")).toBe(true);
  });
});
