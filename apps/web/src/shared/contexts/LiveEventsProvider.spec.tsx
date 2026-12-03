import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import type {
  EventStreamHandlers,
  EventStreamOptions,
} from "@/core/http/eventStream";
import { useLiveEvents } from "@/shared/hooks/useLiveEvents";
import type { LiveEventsListener } from "@/shared/contexts/liveEventsContext";

const stream = vi.hoisted(() => ({
  open: vi.fn(),
  close: vi.fn(),
  handlers: null as EventStreamHandlers | null,
}));
vi.mock("@/core/http/eventStream", () => ({
  openEventStream: (
    path: string,
    names: string[],
    handlers: EventStreamHandlers,
    options: EventStreamOptions,
  ) => {
    stream.open(path, names, options);
    stream.handlers = handlers;
    return stream.close;
  },
}));

const { LiveEventsProvider, LIVE_FALLBACK_MS } =
  await import("./LiveEventsProvider");

function Listener(props: LiveEventsListener & { enabled?: boolean }) {
  useLiveEvents(props, props.enabled);
  return null;
}

const server = () => {
  if (!stream.handlers) throw new Error("no stream");
  return stream.handlers;
};

const EVENT = {
  type: "message.created",
  deviceId: "d1",
  chatId: "c1",
  messageId: "m1",
};

function listen() {
  const listener = { onEvent: vi.fn(), onResync: vi.fn(), onDown: vi.fn() };
  const view = render(
    <LiveEventsProvider>
      <Listener {...listener} />
    </LiveEventsProvider>,
  );
  return { ...listener, ...view };
}

beforeEach(() => {
  vi.clearAllMocks();
  stream.handlers = null;
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("LiveEventsProvider", () => {
  it("opens one stream for every screen, watched for silence, and closes it with the session", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { unmount } = render(
      <LiveEventsProvider>
        <Listener onEvent={first} />
        <Listener onEvent={second} />
      </LiveEventsProvider>,
    );
    expect(stream.open).toHaveBeenCalledTimes(1);
    expect(stream.open).toHaveBeenCalledWith(
      "/events/live",
      ["ready", "resync", "ping"],
      // Two heartbeats of the server.
      { staleAfterMs: 50_000 },
    );

    server().onMessage(EVENT);
    expect(first).toHaveBeenCalledWith(EVENT);
    expect(second).toHaveBeenCalledWith(EVENT);

    unmount();
    expect(stream.close).toHaveBeenCalledTimes(1);
  });

  it("drops what this build does not know, and the heartbeat", () => {
    const { onEvent, onResync } = listen();
    server().onMessage({ type: "chat.deleted", deviceId: "d1" });
    server().onMessage({ type: "chat.updated" });
    server().onMessage(undefined);
    server().onNamed("ping", {});
    expect(onEvent).not.toHaveBeenCalled();
    expect(onResync).not.toHaveBeenCalled();
  });

  it("passes on where an import is, and drops a progress without its numbers", () => {
    const { onEvent } = listen();
    const progress = {
      type: "history_sync.progress",
      deviceId: "d1",
      historySync: { id: "s1", status: "RUNNING", done: 3, total: 10 },
    };
    server().onMessage(progress);
    server().onMessage({ ...progress, historySync: { id: "s1", done: 3 } });
    server().onMessage({ type: "history_sync.progress", deviceId: "d1" });
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith({
      type: "history_sync.progress",
      deviceId: "d1",
      chatId: null,
      messageId: null,
      historySync: {
        id: "s1",
        status: "RUNNING",
        done: 3,
        total: 10,
        errorCode: null,
      },
    });
  });

  it("passes on which way a new message went, and nothing it does not know", () => {
    const { onEvent } = listen();
    server().onMessage({ ...EVENT, direction: "inbound" });
    server().onMessage({ ...EVENT, direction: "sideways" });
    server().onMessage({
      ...EVENT,
      type: "message.updated",
      direction: "inbound",
    });
    expect(onEvent.mock.calls.map(([event]) => event.direction)).toEqual([
      "inbound",
      undefined,
      undefined,
    ]);
  });

  it("asks to read again after a reconnection or a resync, not on the first ready", () => {
    const { onResync, onDown } = listen();
    server().onNamed("ready", {});
    expect(onResync).not.toHaveBeenCalled();

    server().onDown?.(1000);
    expect(onDown).toHaveBeenCalledTimes(1);
    server().onNamed("ready", {});
    server().onNamed("resync", {});
    expect(onResync).toHaveBeenCalledTimes(2);
  });

  it("asks to read again on the first ready when the first try failed", () => {
    const { onResync } = listen();
    server().onDown?.(1000);
    server().onNamed("ready", {});
    expect(onResync).toHaveBeenCalledTimes(1);
  });

  it("says once that the stream dropped, however many tries fail", () => {
    const { onDown } = listen();
    server().onNamed("ready", {});
    server().onDown?.(1000);
    server().onDown?.(2000);
    server().onDown?.(4000);
    expect(onDown).toHaveBeenCalledTimes(1);
    server().onNamed("ready", {});
    server().onDown?.(1000);
    expect(onDown).toHaveBeenCalledTimes(2);
  });

  it("reads again by hand every 30 s while the stream stays down, and stops when it is back", () => {
    const { onResync } = listen();
    server().onNamed("ready", {});
    server().onDown?.(1000);

    act(() => vi.advanceTimersByTime(LIVE_FALLBACK_MS - 1));
    expect(onResync).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onResync).toHaveBeenCalledTimes(1);
    // A retry that fails again does not start a second clock.
    server().onDown?.(2000);
    act(() => vi.advanceTimersByTime(LIVE_FALLBACK_MS));
    expect(onResync).toHaveBeenCalledTimes(2);

    // Back: one read for what was missed, then nothing by hand.
    server().onNamed("ready", {});
    expect(onResync).toHaveBeenCalledTimes(3);
    act(() => vi.advanceTimersByTime(LIVE_FALLBACK_MS * 3));
    expect(onResync).toHaveBeenCalledTimes(3);
  });

  it("stops the fallback with the session", () => {
    const { onResync, unmount } = listen();
    server().onDown?.(1000);
    unmount();
    act(() => vi.advanceTimersByTime(LIVE_FALLBACK_MS * 2));
    expect(onResync).not.toHaveBeenCalled();
  });

  it("stops calling a screen that left or is off", () => {
    const onEvent = vi.fn();
    const off = vi.fn();
    const { rerender } = render(
      <LiveEventsProvider>
        <Listener onEvent={onEvent} />
        <Listener onEvent={off} enabled={false} />
      </LiveEventsProvider>,
    );
    rerender(<LiveEventsProvider>{null}</LiveEventsProvider>);
    server().onMessage({ type: "chat.updated", deviceId: "d1", chatId: "c1" });
    expect(onEvent).not.toHaveBeenCalled();
    expect(off).not.toHaveBeenCalled();
  });
});
