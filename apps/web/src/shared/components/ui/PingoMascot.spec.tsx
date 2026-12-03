import { act } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PingoMascot } from "@pingo/theme/mascot";
import { renderWithProviders } from "@/test/render";

/** The CSS emotion injected: jsdom's computed style does not show animations. */
function injectedCss(): string {
  return [...document.querySelectorAll("style")]
    .map((style) => style.textContent ?? "")
    .join("\n")
    .replace(/\s+/g, "");
}

function mascot(state?: string): HTMLElement {
  const root = document.querySelector<HTMLElement>(
    state ? `[data-mascot-state="${state}"]` : "[data-mascot-state]",
  );
  if (!root) throw new Error("no mascot on the page");
  return root;
}

function part(root: HTMLElement, name: string): SVGGElement {
  const element = root.querySelector<SVGGElement>(`[data-part='${name}']`);
  if (!element) throw new Error(`no part ${name}`);
  return element;
}

/** How far a part was moved by the gaze. */
function offset(name: string, root = mascot()): { x: number; y: number } {
  const match = /translate\((-?[\d.e-]+)px, (-?[\d.e-]+)px\)/.exec(
    part(root, name).style.transform,
  );
  return match ? { x: Number(match[1]), y: Number(match[2]) } : { x: 0, y: 0 };
}

async function nextFrame() {
  await act(
    () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );
}

async function pointerTo(x: number, y: number) {
  window.dispatchEvent(
    new MouseEvent("pointermove", { clientX: x, clientY: y }),
  );
  await nextFrame();
}

/** Seconds of the animation a part runs; 0 when it runs none. */
function animationSeconds(root: HTMLElement, name: string): number {
  const rules = new RegExp(
    `\\.${root.classList[0]}\\[data-part='${name}'\\][^{}]*\\{([^}]*)\\}`,
    "g",
  );
  for (const [, body] of injectedCss().matchAll(rules)) {
    const seconds = /animation:[^;]*?([\d.]+)s/.exec(body);
    if (seconds) return Number(seconds[1]);
  }
  return 0;
}

function mockReducedMotion(
  isReduced: () => boolean,
  onListen?: (listener: () => void) => void,
) {
  const matchMedia = window.matchMedia;
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        ...matchMedia(query),
        get matches() {
          return query.includes("prefers-reduced-motion") && isReduced();
        },
        addEventListener: (_: string, listener: () => void) =>
          onListen?.(listener),
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList,
  );
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("PingoMascot", () => {
  it.each([
    ["xs", "20"],
    ["sm", "28"],
    ["md", "44"],
    ["lg", "96"],
    ["xl", "160"],
  ] as const)("resolves size %s on the shared scale", (size, px) => {
    renderWithProviders(<PingoMascot size={size} />);
    expect(mascot().getAttribute("data-mascot-size")).toBe(px);
  });

  it("frames only the head when cropped to the face", () => {
    renderWithProviders(<PingoMascot size={30} crop="face" />);
    const svg = mascot().querySelector("svg");
    expect(svg?.getAttribute("overflow")).toBe("hidden");
    expect(svg?.getAttribute("viewBox")).not.toBe("0 0 100 100");
  });

  it("gives each mascot its own paint ids", () => {
    renderWithProviders(
      <>
        <PingoMascot />
        <PingoMascot />
      </>,
    );
    const ids = [...document.querySelectorAll("defs [id]")].map(({ id }) => id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("the gaze", () => {
  it("follows the cursor and comes home when it leaves the window", async () => {
    // jsdom lays everything out at (0, 0), so the mascot looks from there.
    renderWithProviders(<PingoMascot />);

    await pointerTo(600, 0);
    expect(offset("eyes").x).toBeGreaterThan(2);
    expect(Math.abs(offset("eyes").y)).toBeLessThan(0.01);

    await pointerTo(0, 600);
    expect(offset("eyes").y).toBeGreaterThan(1);

    window.dispatchEvent(new MouseEvent("pointerout", { relatedTarget: null }));
    await nextFrame();
    expect(offset("eyes")).toEqual({ x: 0, y: 0 });
  });

  it("moves the glasses less than the eyes, so the face has depth", async () => {
    renderWithProviders(<PingoMascot />);
    await pointerTo(600, 0);
    expect(offset("face").x).toBeGreaterThan(0);
    expect(offset("face").x).toBeLessThan(offset("eyes").x);
  });

  it("shares one pointer listener across every mascot on the page", () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const { unmount } = renderWithProviders(
      <>
        <PingoMascot size="sm" />
        <PingoMascot size="lg" />
      </>,
    );
    expect(
      add.mock.calls.filter(([type]) => type === "pointermove"),
    ).toHaveLength(1);

    unmount();
    expect(
      remove.mock.calls.filter(([type]) => type === "pointermove"),
    ).toHaveLength(1);
  });

  it("re-centers the eyes and stops every animation when frozen", async () => {
    const { rerender } = renderWithProviders(<PingoMascot />);
    await pointerTo(600, 0);
    expect(offset("eyes").x).toBeGreaterThan(0);
    expect(animationSeconds(mascot(), "body")).toBeGreaterThan(0);

    rerender(<PingoMascot animated={false} />);
    await pointerTo(0, 600);
    expect(offset("eyes")).toEqual({ x: 0, y: 0 });
    expect(animationSeconds(mascot(), "body")).toBe(0);
  });

  it("stops when reduced motion is switched on mid-session", async () => {
    let isReduced = false;
    let notify: (() => void) | undefined;
    mockReducedMotion(
      () => isReduced,
      (listener) => {
        notify = listener;
      },
    );
    renderWithProviders(<PingoMascot />);
    await pointerTo(600, 0);
    expect(offset("eyes").x).toBeGreaterThan(0);

    isReduced = true;
    act(() => notify?.());
    await pointerTo(0, 600);
    expect(offset("eyes")).toEqual({ x: 0, y: 0 });
  });

  it("switches off every animation and transition under reduced motion", () => {
    renderWithProviders(<PingoMascot />);
    // The mascot's own block, not the app-wide one (`motionGlobalCss`, which
    // shortens every animation on `*, *::before, *::after`).
    const block = [
      ...injectedCss().matchAll(
        /@media\(prefers-reduced-motion:reduce\)\{([^@]*?)\}\}/g,
      ),
    ]
      .map((match) => match[1])
      .find((rule) => !rule.startsWith("*,"));
    expect(block).toMatch(/animation:none!important/);
    expect(block).toMatch(/transition:none!important/);
  });
});

describe("the states", () => {
  it("bounces faster and moves the beak only while speaking", () => {
    renderWithProviders(
      <>
        <PingoMascot state="idle" />
        <PingoMascot state="speaking" />
      </>,
    );
    expect(animationSeconds(mascot("speaking"), "body")).toBeLessThan(
      animationSeconds(mascot("idle"), "body"),
    );
    expect(animationSeconds(mascot("speaking"), "beak-lower")).toBeGreaterThan(
      0,
    );
    expect(animationSeconds(mascot("idle"), "beak-lower")).toBe(0);
  });

  it("glints the lenses only while thinking", () => {
    renderWithProviders(
      <>
        <PingoMascot state="idle" />
        <PingoMascot state="thinking" />
      </>,
    );
    expect(animationSeconds(mascot("thinking"), "glint")).toBeGreaterThan(0);
    expect(animationSeconds(mascot("idle"), "glint")).toBe(0);
  });
});

describe("the idle quirks", () => {
  const quirk = () => mascot().getAttribute("data-mascot-quirk");

  it("loops a pinned quirk, and none when frozen or busy", () => {
    const { rerender } = renderWithProviders(<PingoMascot quirk="wave" />);
    expect(quirk()).toBe("wave");
    rerender(<PingoMascot quirk="wave" animated={false} />);
    expect(quirk()).toBe("none");
    rerender(<PingoMascot quirk="wave" state="thinking" />);
    expect(quirk()).toBe("none");
  });

  it("draws every part the quirk rules move", () => {
    renderWithProviders(<PingoMascot />);
    const moved = new Set(
      [
        ...injectedCss().matchAll(
          /data-mascot-quirk='\w+'\]\[data-part='([\w-]+)'\]/g,
        ),
      ].map(([, name]) => name),
    );
    expect(moved.size).toBeGreaterThan(8);
    for (const name of moved) expect(() => part(mascot(), name)).not.toThrow();
  });

  it("plays a random quirk after a pause, never the same twice in a row", () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0);
    renderWithProviders(<PingoMascot />);
    expect(quirk()).toBe("none");
    act(() => vi.advanceTimersByTime(3500));
    expect(quirk()).toBe("wink");
    act(() => vi.advanceTimersByTime(2200));
    expect(quirk()).toBe("none");
    act(() => vi.advanceTimersByTime(3500));
    expect(quirk()).toBe("look");
  });

  it("dozes off when the mouse rests and wakes when it moves", () => {
    vi.useFakeTimers();
    renderWithProviders(<PingoMascot />);
    const move = () =>
      act(() => {
        window.dispatchEvent(
          new MouseEvent("pointermove", { clientX: 10, clientY: 10 }),
        );
      });

    act(() => vi.advanceTimersByTime(8000));
    move();
    act(() => vi.advanceTimersByTime(8000));
    expect(quirk()).not.toBe("sleepy");
    act(() => vi.advanceTimersByTime(4000));
    expect(quirk()).toBe("sleepy");
    move();
    expect(quirk()).not.toBe("sleepy");
  });

  it("stays awake while someone types, and stops listening once unmounted", () => {
    const remove = vi.spyOn(window, "removeEventListener");
    vi.useFakeTimers();
    const { unmount } = renderWithProviders(<PingoMascot />);
    const type = () =>
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
      });

    act(() => vi.advanceTimersByTime(8000));
    type();
    act(() => vi.advanceTimersByTime(8000));
    expect(quirk()).not.toBe("sleepy");
    act(() => vi.advanceTimersByTime(4000));
    expect(quirk()).toBe("sleepy");
    type();
    expect(quirk()).not.toBe("sleepy");

    unmount();
    expect(
      remove.mock.calls.filter(([event]) => event === "keydown"),
    ).toHaveLength(1);
  });

  it("plays nothing under reduced motion", () => {
    mockReducedMotion(() => true);
    vi.useFakeTimers();
    renderWithProviders(<PingoMascot />);
    act(() => vi.advanceTimersByTime(30_000));
    expect(quirk()).toBe("none");
  });
});
