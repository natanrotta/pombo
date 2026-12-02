import "reflect-metadata";
import type { LiveEventDTO } from "@pingo/shared-types";
import type { LiveStream } from "@modules/events/domain/provider/live-events-listener.interface";
import { FakeLiveEventsListener } from "@modules/events/test/fake-live-events.listener";
import { TooManyRequestsError } from "@shared/error";
import {
  MAX_LIVE_STREAMS,
  MAX_LIVE_STREAMS_PER_ACCOUNT,
  OpenLiveStreamUseCase,
} from "./open-live-stream.use-case";

const EVENT: LiveEventDTO = {
  type: "message.created",
  deviceId: "d-1",
  chatId: "c-1",
  messageId: "m-1",
};

const stream = (): LiveStream & { send: ReturnType<typeof vi.fn> } => ({
  send: vi.fn(),
  resync: vi.fn(),
  end: vi.fn(),
});

describe("OpenLiveStreamUseCase", () => {
  let listener: FakeLiveEventsListener;
  let sut: OpenLiveStreamUseCase;

  beforeEach(() => {
    listener = new FakeLiveEventsListener();
    sut = new OpenLiveStreamUseCase(listener);
  });

  it("tells a stream only what happens in its own account", () => {
    const mine = stream();
    const theirs = stream();
    sut.execute("acc-1", mine);
    sut.execute("acc-2", theirs);

    listener.emit("acc-1", EVENT);

    expect(mine.send).toHaveBeenCalledWith(EVENT);
    expect(theirs.send).not.toHaveBeenCalled();
  });

  it("stops telling a stream once it is closed", () => {
    const mine = stream();
    const stop = sut.execute("acc-1", mine);

    stop();
    listener.emit("acc-1", EVENT);

    expect(mine.send).not.toHaveBeenCalled();
    expect(listener.count("acc-1")).toBe(0);
  });

  it("refuses a stream past the limit of the account, not of others", () => {
    for (let i = 0; i < MAX_LIVE_STREAMS_PER_ACCOUNT; i++) {
      sut.execute("acc-1", stream());
    }

    expect(() => sut.execute("acc-1", stream())).toThrow(TooManyRequestsError);
    expect(() => sut.execute("acc-2", stream())).not.toThrow();
  });

  it("refuses any stream once the replica holds its limit", () => {
    vi.spyOn(listener, "total").mockReturnValue(MAX_LIVE_STREAMS);

    expect(() => sut.execute("acc-1", stream())).toThrow(TooManyRequestsError);
  });

  it("takes one again once another closes", () => {
    const stops = Array.from({ length: MAX_LIVE_STREAMS_PER_ACCOUNT }, () =>
      sut.execute("acc-1", stream()),
    );

    stops[0]!();

    expect(() => sut.execute("acc-1", stream())).not.toThrow();
  });
});
