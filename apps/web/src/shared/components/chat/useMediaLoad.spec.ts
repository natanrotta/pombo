import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { MediaStatus } from "@pingo/shared-types";
import { useMediaLoad } from "./useMediaLoad";

const render = (status: MediaStatus | undefined, src = "/api/media/1") =>
  renderHook(
    (props: { src: string | undefined; status: MediaStatus | undefined }) =>
      useMediaLoad(props.src, props.status),
    { initialProps: { src, status } },
  );

describe("useMediaLoad", () => {
  it("is ready until the element fails, whatever the copy's status", () => {
    for (const status of [
      "pending",
      "stored",
      "failed",
      "not_stored",
      undefined,
    ] as const) {
      expect(render(status).result.current.state).toBe("ready");
    }
  });

  it("is unavailable when the channel no longer has the file", () => {
    expect(render("unavailable").result.current.state).toBe("unavailable");
  });

  it("offers a retry for a file that did not load, and tries again on it", () => {
    const { result } = render("stored");
    act(() => result.current.onError());
    expect(result.current.state).toBe("failed");

    const before = result.current.attempt;
    act(() => result.current.retry());
    expect(result.current.state).toBe("ready");
    expect(result.current.attempt).toBe(before + 1);
  });

  it("waits while the file is being copied, and tries again when it is stored", () => {
    const { result, rerender } = render("pending");
    act(() => result.current.onError());
    expect(result.current.state).toBe("preparing");

    const before = result.current.attempt;
    rerender({ src: "/api/media/1", status: "stored" });
    expect(result.current.state).toBe("ready");
    expect(result.current.attempt).toBe(before + 1);
  });

  it("ignores the failure of an earlier try", () => {
    const { result } = render("stored");
    const staleError = result.current.onError;
    act(() => result.current.retry());
    act(() => staleError());
    expect(result.current.state).toBe("ready");
  });

  it("does not load a file again when its status changes after it loaded", () => {
    const { result, rerender } = render("pending");
    const before = result.current.attempt;
    rerender({ src: "/api/media/1", status: "stored" });
    expect(result.current.attempt).toBe(before);
  });
});
