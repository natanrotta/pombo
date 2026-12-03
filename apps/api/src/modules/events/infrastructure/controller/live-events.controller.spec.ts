import "reflect-metadata";
import { EventEmitter } from "node:events";
import type { Request, Response } from "express";
import type { LiveEventDTO } from "@pingo/shared-types";
import {
  MAX_LIVE_STREAMS_PER_ACCOUNT,
  OpenLiveStreamUseCase,
} from "@modules/events/application/use-case/live";
import { FakeLiveEventsListener } from "@modules/events/test/fake-live-events.listener";
import { TooManyRequestsError } from "@shared/error";
import {
  HEARTBEAT_MS,
  LiveEventsController,
  MAX_BUFFERED_BYTES,
  STREAM_LIFETIME_MS,
} from "./live-events.controller";

const { listener } = vi.hoisted(() => ({
  listener: { current: null as unknown },
}));
vi.mock("tsyringe", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  container: {
    resolve: vi.fn(
      () =>
        new OpenLiveStreamUseCase(listener.current as FakeLiveEventsListener),
    ),
  },
}));

const EVENT: LiveEventDTO = {
  type: "message.created",
  deviceId: "d-1",
  chatId: "c-1",
  messageId: "m-1",
};

function open(accountId = "acc-1") {
  const req = Object.assign(new EventEmitter(), {
    auth: { userId: "u-1", accountId, language: "pt-BR" },
  }) as unknown as Request & EventEmitter;
  const chunks: string[] = [];
  const res = Object.assign(new EventEmitter(), {
    writableLength: 0,
    destroyed: false,
    status: vi.fn(),
    set: vi.fn(),
    flushHeaders: vi.fn(),
    write: vi.fn((chunk: string) => chunks.push(chunk)),
    end: vi.fn(),
  });
  res.status.mockReturnValue(res);
  res.set.mockReturnValue(res);
  const output = () => chunks.join("");
  return { req, res, output, response: res as unknown as Response };
}

describe("LiveEventsController", () => {
  let fake: FakeLiveEventsListener;
  const controller = new LiveEventsController();

  beforeEach(() => {
    vi.useFakeTimers();
    fake = new FakeLiveEventsListener();
    listener.current = fake;
  });
  afterEach(() => vi.useRealTimers());

  it("opens an event stream that starts with the retry and the server's clock", () => {
    vi.setSystemTime(new Date("2026-12-02T10:00:00.000Z"));
    const { req, res, response, output } = open();

    controller.stream(req, response);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.set).toHaveBeenCalledWith(
      expect.objectContaining({
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
      }),
    );
    expect(res.flushHeaders).toHaveBeenCalled();
    expect(output()).toBe(
      "retry: 3000\n\n" +
        'event: ready\ndata: {"serverTime":"2026-12-02T10:00:00.000Z"}\n\n',
    );
  });

  it("sends the events of the session's account, and only those", () => {
    const { req, response, output } = open("acc-1");
    controller.stream(req, response);

    fake.emit("acc-2", { ...EVENT, messageId: "other" });
    fake.emit("acc-1", EVENT);

    expect(output()).toContain(`\ndata: ${JSON.stringify(EVENT)}\n\n`);
    expect(output()).not.toContain("other");
  });

  it("asks the browser to read again when events may have been missed", () => {
    const { req, response, output } = open();
    controller.stream(req, response);

    fake.reconnect();

    expect(output()).toContain("event: resync\ndata: {}\n\n");
  });

  // Retargeted on purpose (E22): a comment kept proxies awake but the browser
  // never saw it; a named event tells it that the stream still works.
  it("keeps the connection alive with a ping the browser can see", () => {
    const { req, response, output } = open();
    controller.stream(req, response);
    expect(output()).not.toContain("event: ping");

    vi.advanceTimersByTime(HEARTBEAT_MS);
    expect(output()).toContain("event: ping\ndata: {}\n\n");
    vi.advanceTimersByTime(HEARTBEAT_MS);
    expect(output().split("event: ping").length - 1).toBe(2);
  });

  it("lets go of the stream when the browser leaves", () => {
    const { req, res, response } = open();
    controller.stream(req, response);

    res.emit("close");
    fake.emit("acc-1", EVENT);
    vi.advanceTimersByTime(HEARTBEAT_MS);

    expect(fake.count("acc-1")).toBe(0);
    expect(res.write).toHaveBeenCalledTimes(2);
    expect(res.end).toHaveBeenCalledTimes(1);
  });

  it("lets go at once of a browser that left while its session was checked", () => {
    const { req, res, response } = open();
    res.destroyed = true;

    controller.stream(req, response);

    expect(res.end).toHaveBeenCalledTimes(1);
    expect(fake.count("acc-1")).toBe(0);
  });

  it("ends the stream after its lifetime, so the browser signs in again", () => {
    const { req, res, response } = open();
    controller.stream(req, response);

    vi.advanceTimersByTime(STREAM_LIFETIME_MS * 1.2);

    expect(res.end).toHaveBeenCalledTimes(1);
    expect(fake.count("acc-1")).toBe(0);
  });

  it("closes a reader that fell too far behind", () => {
    const { req, res, response } = open();
    controller.stream(req, response);

    res.writableLength = MAX_BUFFERED_BYTES + 1;
    fake.emit("acc-1", EVENT);

    expect(res.end).toHaveBeenCalledTimes(1);
    expect(fake.count("acc-1")).toBe(0);
  });

  it("ends the stream when the server goes away", async () => {
    const { req, res, response } = open();
    controller.stream(req, response);

    await fake.shutdown();

    expect(res.end).toHaveBeenCalledTimes(1);
  });

  it("refuses past the limit before writing anything", () => {
    for (let i = 0; i < MAX_LIVE_STREAMS_PER_ACCOUNT; i++) {
      const { req, response } = open();
      controller.stream(req, response);
    }
    const { req, res, response } = open();

    expect(() => controller.stream(req, response)).toThrow(
      TooManyRequestsError,
    );
    expect(res.status).not.toHaveBeenCalled();
    expect(res.write).not.toHaveBeenCalled();
  });
});
