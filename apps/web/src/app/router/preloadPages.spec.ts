import { describe, expect, it, vi } from "vitest";
import {
  PRELOAD_FALLBACK_MS,
  PRELOAD_IDLE_TIMEOUT_MS,
  schedulePagePreload,
} from "./preloadPages";

function fakeWindow({
  idle = true,
  saveData = false,
}: { idle?: boolean; saveData?: boolean } = {}) {
  const idleCallbacks: (() => void)[] = [];
  const timers: (() => void)[] = [];
  const win = {
    requestIdleCallback: idle
      ? vi.fn((callback: () => void) => idleCallbacks.push(callback))
      : undefined,
    cancelIdleCallback: idle ? vi.fn() : undefined,
    setTimeout: vi.fn((callback: () => void) => timers.push(callback)),
    clearTimeout: vi.fn(),
    navigator: { connection: { saveData } },
  };
  return { win, idleCallbacks, timers };
}

describe("schedulePagePreload", () => {
  it("loads every screen once the browser is idle, not before", () => {
    const { win, idleCallbacks } = fakeWindow();
    const loaders = [
      vi.fn().mockResolvedValue({}),
      vi.fn().mockResolvedValue({}),
    ];
    schedulePagePreload(loaders, win);

    expect(loaders[0]).not.toHaveBeenCalled();
    expect(win.requestIdleCallback).toHaveBeenCalledWith(expect.any(Function), {
      timeout: PRELOAD_IDLE_TIMEOUT_MS,
    });
    idleCallbacks[0]!();
    for (const load of loaders) expect(load).toHaveBeenCalledTimes(1);
  });

  it("waits a moment where there is no idle callback", () => {
    const { win, timers } = fakeWindow({ idle: false });
    const load = vi.fn().mockResolvedValue({});
    schedulePagePreload([load], win);

    expect(win.setTimeout).toHaveBeenCalledWith(
      expect.any(Function),
      PRELOAD_FALLBACK_MS,
    );
    timers[0]!();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("loads nothing on a connection that saves data", () => {
    const { win } = fakeWindow({ saveData: true });
    const load = vi.fn().mockResolvedValue({});
    schedulePagePreload([load], win);

    expect(win.requestIdleCallback).not.toHaveBeenCalled();
    expect(win.setTimeout).not.toHaveBeenCalled();
  });

  it("can be called off before it runs", () => {
    const { win } = fakeWindow();
    schedulePagePreload([vi.fn()], win)();
    expect(win.cancelIdleCallback).toHaveBeenCalledTimes(1);
  });

  it("leaves a load that fails to the route", async () => {
    const { win, idleCallbacks } = fakeWindow();
    const failing = vi.fn().mockRejectedValue(new Error("offline"));
    schedulePagePreload([failing], win);

    expect(() => idleCallbacks[0]!()).not.toThrow();
    await expect(failing.mock.results[0]!.value).rejects.toThrow("offline");
  });
});
