import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useMessagingWindow } from "./useMessagingWindow";

const NOW = Date.parse("2026-01-01T12:00:00.000Z");
const MINUTE = 60_000;
const at = (ms: number) => new Date(NOW + ms).toISOString();

const render = (closesAt: string | null, offset = 0) =>
  renderHook(
    (props: { closesAt: string | null; offset: number }) =>
      useMessagingWindow(props.closesAt, props.offset),
    { initialProps: { closesAt, offset } },
  );
const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("useMessagingWindow", () => {
  it("counts down by itself and closes on time", () => {
    const { result } = render(at(2 * MINUTE + 500));
    expect(result.current).toEqual({
      state: "open",
      minutesLeft: 2,
      isExpiring: true,
    });
    advance(501);
    expect(result.current.minutesLeft).toBe(1);
    advance(MINUTE);
    expect(result.current).toMatchObject({ state: "open", minutesLeft: 0 });
    advance(MINUTE);
    expect(result.current.state).toBe("closed");
  });

  it("warns in the last hour, with no request in between", () => {
    const { result } = render(at(60 * MINUTE + 1));
    expect(result.current.isExpiring).toBe(false);
    advance(MINUTE);
    expect(result.current.isExpiring).toBe(true);
  });

  it("follows the clock of the server, not the one of the browser", () => {
    // The browser is ten minutes late.
    const { result } = render(at(5 * MINUTE), 10 * MINUTE);
    expect(result.current.state).toBe("closed");
    expect(render(at(-5 * MINUTE), -10 * MINUTE).result.current.state).toBe(
      "open",
    );
  });

  it("opens again when the person writes", () => {
    const { result, rerender } = render(at(MINUTE));
    advance(2 * MINUTE);
    expect(result.current.state).toBe("closed");
    rerender({ closesAt: at(24 * 60 * MINUTE), offset: 0 });
    expect(result.current.state).toBe("open");
    // And it counts down again.
    advance(24 * 60 * MINUTE);
    expect(result.current.state).toBe("closed");
  });

  it("tells a closed window from one that never opened", () => {
    expect(render(null).result.current.state).toBe("never");
    expect(render(at(-1)).result.current.state).toBe("closed");
  });
});
