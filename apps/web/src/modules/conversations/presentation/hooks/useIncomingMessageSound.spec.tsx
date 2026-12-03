import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { fakeLiveEvents } from "@/test/liveEvents";
import {
  INCOMING_SOUND_URL,
  useIncomingMessageSound,
} from "./useIncomingMessageSound";

const play = vi.fn<[], Promise<void>>();
const created: string[] = [];

class FakeAudio {
  currentTime = 5;
  constructor(url: string) {
    created.push(url);
  }
  play = play;
}

let visibility: DocumentVisibilityState = "hidden";

function setup() {
  const live = fakeLiveEvents();
  renderHook(() => useIncomingMessageSound(), { wrapper: live.Provider });
  const inbound = (messageId: string) =>
    live.emit({
      type: "message.created",
      chatId: "c1",
      messageId,
      direction: "inbound",
    });
  return { live, inbound };
}

beforeEach(() => {
  play.mockReset().mockResolvedValue(undefined);
  created.length = 0;
  visibility = "hidden";
  vi.stubGlobal("Audio", FakeAudio);
  vi.spyOn(document, "visibilityState", "get").mockImplementation(
    () => visibility,
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("useIncomingMessageSound", () => {
  it("pops for a message that comes in while the tab is hidden", () => {
    const { inbound } = setup();
    inbound("m1");
    expect(created).toEqual([INCOMING_SOUND_URL]);
    expect(play).toHaveBeenCalledTimes(1);
    // Another one reuses the sound, from its start.
    inbound("m2");
    expect(created).toHaveLength(1);
    expect(play).toHaveBeenCalledTimes(2);
  });

  it("keeps quiet while the tab is on screen", () => {
    const { inbound } = setup();
    visibility = "visible";
    inbound("m1");
    expect(play).not.toHaveBeenCalled();
  });

  it("pops once per message", () => {
    const { inbound } = setup();
    inbound("m1");
    inbound("m1");
    expect(play).toHaveBeenCalledTimes(1);
    // Seen while on screen: it does not pop later either.
    visibility = "visible";
    inbound("m2");
    visibility = "hidden";
    inbound("m2");
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("never pops for what goes out, an update, or an event without direction", () => {
    const { live } = setup();
    live.emit({ type: "message.created", messageId: "o1", direction: "outbound" });
    live.emit({ type: "message.created", messageId: "x1" });
    live.emit({ type: "message.updated", messageId: "u1", direction: "inbound" });
    live.emit({ type: "chat.updated", chatId: "c1" });
    expect(play).not.toHaveBeenCalled();
  });

  it("is a silent no-op when the browser blocks the sound", async () => {
    const { inbound } = setup();
    play.mockRejectedValue(new DOMException("blocked", "NotAllowedError"));
    expect(() => inbound("m1")).not.toThrow();
    await Promise.resolve();
    play.mockImplementation(() => {
      throw new Error("no audio");
    });
    expect(() => inbound("m2")).not.toThrow();
  });
});
