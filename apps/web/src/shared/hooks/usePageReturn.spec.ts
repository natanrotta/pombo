import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { usePageReturn } from "./usePageReturn";

let visibility: DocumentVisibilityState = "visible";

beforeEach(() => {
  vi.useFakeTimers();
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(
    () => visibility,
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const focus = () => act(() => window.dispatchEvent(new Event("focus")));
const visibilityChange = (to: DocumentVisibilityState) =>
  act(() => {
    visibility = to;
    document.dispatchEvent(new Event("visibilitychange"));
  });
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe("usePageReturn", () => {
  it("calls once when the window gets the focus and the tab shows together", () => {
    const onReturn = vi.fn();
    renderHook(() => usePageReturn(onReturn));
    focus();
    visibilityChange("visible");
    wait(499);
    expect(onReturn).not.toHaveBeenCalled();
    wait(1);
    expect(onReturn).toHaveBeenCalledTimes(1);

    focus();
    wait(500);
    expect(onReturn).toHaveBeenCalledTimes(2);
  });

  it("does not call when the tab is hidden", () => {
    const onReturn = vi.fn();
    renderHook(() => usePageReturn(onReturn));
    visibilityChange("hidden");
    wait(1_000);
    expect(onReturn).not.toHaveBeenCalled();
  });

  it("calls the latest callback", () => {
    const first = vi.fn();
    const latest = vi.fn();
    const { rerender } = renderHook(({ run }) => usePageReturn(run), {
      initialProps: { run: first },
    });
    rerender({ run: latest });
    focus();
    wait(500);
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
  });

  it("stays quiet while off and once gone", () => {
    const onReturn = vi.fn();
    const { rerender, unmount } = renderHook(
      ({ enabled }) => usePageReturn(onReturn, enabled),
      { initialProps: { enabled: false } },
    );
    focus();
    wait(500);
    expect(onReturn).not.toHaveBeenCalled();

    rerender({ enabled: true });
    focus();
    unmount();
    wait(500);
    expect(onReturn).not.toHaveBeenCalled();
  });
});
