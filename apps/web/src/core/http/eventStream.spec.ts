import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backoffDelay, openEventStream as open } from "./eventStream";

/** An EventSource a test drives: `open`ed by the code, fed by the test. */
class FakeEventSource {
  static all: FakeEventSource[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  private named = new Map<string, (event: MessageEvent) => void>();

  constructor(
    readonly url: string,
    readonly init?: EventSourceInit,
  ) {
    FakeEventSource.all.push(this);
  }

  addEventListener(name: string, listener: (event: MessageEvent) => void) {
    this.named.set(name, listener);
  }

  close() {
    this.closed = true;
  }

  message(data: unknown) {
    this.onmessage?.(
      new MessageEvent("message", { data: JSON.stringify(data) }),
    );
  }

  emit(name: string, data: unknown) {
    this.named.get(name)?.(
      new MessageEvent(name, { data: JSON.stringify(data) }),
    );
  }

  fail() {
    this.onerror?.();
  }
}

/** Every stream a test opened is closed after it: none is left listening. */
const closers: (() => void)[] = [];
const openEventStream = (...args: Parameters<typeof open>) => {
  const close = open(...args);
  closers.push(close);
  return close;
};

const latest = () => FakeEventSource.all[FakeEventSource.all.length - 1];

beforeEach(() => {
  FakeEventSource.all = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.useFakeTimers();
});
afterEach(() => {
  closers.splice(0).forEach((close) => close());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("backoffDelay", () => {
  it("doubles from a second up to thirty, spread over the upper half", () => {
    expect(backoffDelay(0, () => 0)).toBe(500);
    expect(backoffDelay(0, () => 1)).toBe(1000);
    expect(backoffDelay(3, () => 1)).toBe(8000);
    expect(backoffDelay(20, () => 0)).toBe(15_000);
    expect(backoffDelay(20, () => 1)).toBe(30_000);
  });
});

describe("openEventStream", () => {
  const handlers = () => ({
    onMessage: vi.fn(),
    onNamed: vi.fn(),
    onDown: vi.fn(),
  });

  it("opens with the session cookie and passes on what arrives", () => {
    const on = handlers();
    openEventStream("/events/live", ["ready"], on);
    expect(latest().url).toMatch(/\/events\/live$/);
    expect(latest().init).toEqual({ withCredentials: true });

    latest().message({ type: "chat.updated" });
    latest().emit("ready", { serverTime: "x" });
    expect(on.onMessage).toHaveBeenCalledWith({ type: "chat.updated" });
    expect(on.onNamed).toHaveBeenCalledWith("ready", { serverTime: "x" });
  });

  it("opens again after a drop, waiting longer each time until it works", () => {
    vi.spyOn(Math, "random").mockReturnValue(1);
    const on = handlers();
    openEventStream("/events/live", ["ready"], on);

    latest().fail();
    expect(FakeEventSource.all[0].closed).toBe(true);
    expect(on.onDown).toHaveBeenLastCalledWith(1000);
    vi.advanceTimersByTime(1000);
    expect(FakeEventSource.all).toHaveLength(2);

    latest().fail();
    expect(on.onDown).toHaveBeenLastCalledWith(2000);
    vi.advanceTimersByTime(1999);
    expect(FakeEventSource.all).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeEventSource.all).toHaveLength(3);

    // It worked: the next drop starts over.
    latest().emit("ready", {});
    latest().fail();
    expect(on.onDown).toHaveBeenLastCalledWith(1000);
  });

  it("does not wait out the backoff when the network is back", () => {
    openEventStream("/events/live", [], handlers());
    latest().fail();
    window.dispatchEvent(new Event("online"));
    expect(FakeEventSource.all).toHaveLength(2);
  });

  it("closes for good, with nothing left to open it again", () => {
    const close = openEventStream("/events/live", [], handlers());
    latest().fail();
    close();
    vi.advanceTimersByTime(60_000);
    window.dispatchEvent(new Event("online"));
    expect(FakeEventSource.all).toHaveLength(1);

    const closeOpen = openEventStream("/events/live", [], handlers());
    closeOpen();
    expect(latest().closed).toBe(true);
  });

  it("ignores data that is not JSON", () => {
    const on = handlers();
    openEventStream("/events/live", [], on);
    latest().onmessage?.(new MessageEvent("message", { data: "{" }));
    expect(on.onMessage).toHaveBeenCalledWith(undefined);
  });

  it("opens again a stream that goes silent, and not one that keeps talking", () => {
    vi.spyOn(Math, "random").mockReturnValue(1);
    const on = handlers();
    openEventStream("/events/live", ["ping"], on, { staleAfterMs: 50_000 });

    // A heartbeat inside the window keeps it.
    vi.advanceTimersByTime(40_000);
    latest().emit("ping", {});
    vi.advanceTimersByTime(40_000);
    expect(FakeEventSource.all).toHaveLength(1);
    expect(on.onDown).not.toHaveBeenCalled();

    // Silence past it: closed, and opened again after the backoff.
    vi.advanceTimersByTime(10_000);
    expect(FakeEventSource.all[0].closed).toBe(true);
    expect(on.onDown).toHaveBeenCalledWith(1000);
    vi.advanceTimersByTime(1000);
    expect(FakeEventSource.all).toHaveLength(2);
    expect(latest().closed).toBe(false);
  });
});
