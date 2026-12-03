import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { usePageVisible } from "./usePageVisible";

const setVisibility = (state: DocumentVisibilityState) => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("usePageVisible", () => {
  it("follows the visibility of the tab", () => {
    const { result } = renderHook(() => usePageVisible());
    expect(result.current).toBe(true);
    setVisibility("hidden");
    expect(result.current).toBe(false);
    setVisibility("visible");
    expect(result.current).toBe(true);
  });
});
