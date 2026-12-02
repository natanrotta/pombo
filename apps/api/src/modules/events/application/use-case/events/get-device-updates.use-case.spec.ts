import { GetDeviceUpdatesUseCase } from "./get-device-updates.use-case";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { FakeDeviceEventsListener } from "@modules/events/test/fake-device-events.listener";
import { InMemoryDeviceEventsRepository } from "@modules/events/test/in-memory-device-events.repository";
import { ErrorCodes } from "@shared/error/error-codes";

describe("GetDeviceUpdatesUseCase", () => {
  let events: InMemoryDeviceEventsRepository;
  let conversations: InMemoryConversationsRepository;
  let listener: FakeDeviceEventsListener;
  let devices: InMemoryDevicesRepository;
  let sut: GetDeviceUpdatesUseCase;
  let deviceId: string;

  const append = (count: number): void => {
    for (let i = 0; i < count; i++) {
      events.append(deviceId, "session.status", { status: "CONNECTED" });
    }
  };
  const get = (query: { cursor?: number; limit?: number } = {}) =>
    sut.execute("a", deviceId, { limit: 50, waitSeconds: 0, ...query });
  const seqs = (page: { events: { seq: number }[] }): number[] =>
    page.events.map((event) => event.seq);

  beforeEach(() => {
    devices = new InMemoryDevicesRepository();
    events = new InMemoryDeviceEventsRepository();
    conversations = new InMemoryConversationsRepository("a");
    listener = new FakeDeviceEventsListener();
    sut = new GetDeviceUpdatesUseCase(devices, events, conversations, listener);
    deviceId = devices.seed({ accountId: "a" }).id;
  });

  it("follows the log: nothing skipped, nothing repeated", async () => {
    append(5);
    const seen: number[] = [];
    let cursor = 0;
    let hasMore = true;
    while (hasMore) {
      const page = await get({ cursor, limit: 2 });
      seen.push(...seqs(page));
      ({ cursor, hasMore } = page);
    }
    expect(seen).toEqual([1, 2, 3, 4, 5]);
    append(1);
    expect(seqs(await get({ cursor }))).toEqual([6]);
  });

  it("without a cursor starts at the latest events", async () => {
    append(5);
    const page = await get({ limit: 2 });
    expect(seqs(page)).toEqual([4, 5]);
    expect(page).toMatchObject({ cursor: 5, hasMore: false, gap: false });
  });

  it("works on a device with no events yet", async () => {
    expect(await get()).toEqual({
      events: [],
      cursor: 0,
      hasMore: false,
      gap: false,
    });
    expect(await get({ cursor: 0 })).toMatchObject({ cursor: 0, gap: false });
  });

  it("reports a gap when events after the cursor were purged", async () => {
    append(5);
    events.purgeUpTo(deviceId, 3);
    const late = await get({ cursor: 1 });
    expect(late.gap).toBe(true);
    expect(seqs(late)).toEqual([4, 5]);
    // Exactly at the edge, nothing was missed.
    expect((await get({ cursor: 3 })).gap).toBe(false);
  });

  it("reports a gap when everything after the cursor was purged", async () => {
    append(5);
    events.purgeUpTo(deviceId, 5);
    expect(await get({ cursor: 2 })).toEqual({
      events: [],
      cursor: 5,
      hasMore: false,
      gap: true,
    });
    expect((await get({ cursor: 5 })).gap).toBe(false);
  });

  it("does not trust a cursor ahead of the log", async () => {
    append(2);
    expect(await get({ cursor: 900 })).toMatchObject({ cursor: 2, gap: true });
  });

  it("attaches the message, or null when it was already purged", async () => {
    const stored = conversations.addMessage({ deviceId, chatJid: "1@lid" });
    for (const messageId of [stored.id, "purged"]) {
      events.append(deviceId, "message.received", {
        messageId,
        chatId: "chat-1@lid",
        chatJid: "1@lid",
        messageType: "text",
      });
    }
    append(1);

    const { events: found } = await get({ cursor: 0 });
    expect(found[0]!.message).toEqual(stored.toJSON());
    expect(found[1]!.message).toBeNull();
    expect(found[2]).not.toHaveProperty("message");
  });

  it("attaches to a reaction the message it reacts to, when it is stored", async () => {
    const stored = conversations.addMessage({ deviceId, chatJid: "1@lid" });
    for (const messageId of [stored.id, null]) {
      events.append(deviceId, "message.reaction", {
        chatId: "chat-1@lid",
        chatJid: "1@lid",
        messageId,
        targetWaMessageId: "WA",
        emoji: "👍",
        fromMe: false,
        sender: "1@lid",
        senderName: "Ana",
      });
    }

    const { events: found } = await get({ cursor: 0 });
    expect(found.map(({ type }) => type)).toEqual([
      "message.reaction",
      "message.reaction",
    ]);
    expect(found[0]!.message).toEqual(stored.toJSON());
    expect(found[1]!.message).toBeNull();
  });

  it("hands the status of a reaction we sent as it was told: it says what it was", async () => {
    deviceId = devices.seedOfficial({ accountId: "a" }).id;
    events.append(deviceId, "message.status", {
      outboxId: "r1",
      status: "FAILED",
      reason: "expired",
      messageType: "reaction",
    });

    const { events: found } = await get({ cursor: 0 });
    expect(found).toEqual([
      expect.objectContaining({
        type: "message.status",
        payload: {
          outboxId: "r1",
          status: "FAILED",
          reason: "expired",
          messageType: "reaction",
        },
      }),
    ]);
    // It names no message of the chat: none is looked for.
    expect(found[0]).not.toHaveProperty("message");
  });

  it("follows an official device too", async () => {
    deviceId = devices.seedOfficial({ accountId: "a" }).id;
    events.append(deviceId, "official.status", { status: "ACTIVE" });
    expect((await get({ cursor: 0 })).events).toMatchObject([
      { seq: 1, type: "official.status", payload: { status: "ACTIVE" } },
    ]);
  });

  it("listens to nothing when it does not wait", async () => {
    const subscribe = vi.spyOn(listener, "subscribe");
    await get();
    expect(subscribe).not.toHaveBeenCalled();
  });

  it("never reads another account's device", async () => {
    await expect(
      sut.execute("b", deviceId, { limit: 50, waitSeconds: 0 }),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
  });

  describe("waiting", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    const wait = (signal?: AbortSignal) =>
      sut.execute(
        "a",
        deviceId,
        { cursor: 0, limit: 50, waitSeconds: 10 },
        signal,
      );

    const flush = () => vi.advanceTimersByTimeAsync(0);
    const isDone = async (pending: Promise<unknown>): Promise<boolean> => {
      const waiting = Symbol("waiting");
      await flush();
      return (await Promise.race([pending, waiting])) !== waiting;
    };

    it("answers as soon as it is told that something happened", async () => {
      const pending = wait();
      await vi.advanceTimersByTimeAsync(2500);
      append(1);
      expect(await isDone(pending)).toBe(false);

      listener.emit(deviceId);
      expect(await isDone(pending)).toBe(true); // no timer was advanced
      expect(seqs(await pending)).toEqual([1]);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("misses nothing that happens between subscribing and the first read", async () => {
      const read = events.listAfter.bind(events);
      vi.spyOn(events, "listAfter").mockImplementationOnce(async (...args) => {
        const found = await read(...args);
        append(1);
        listener.emit(deviceId);
        return found;
      });
      const pending = wait();
      expect(await isDone(pending)).toBe(true);
      expect(seqs(await pending)).toEqual([1]);
    });

    it("subscribes before it reads", async () => {
      vi.spyOn(events, "listAfter").mockImplementationOnce(async () => {
        expect(listener.size).toBe(1);
        return [];
      });
      const pending = wait();
      await vi.advanceTimersByTimeAsync(10_000);
      await pending;
      expect.assertions(1);
    });

    it("does not wake up for another device", async () => {
      const list = vi.spyOn(events, "listAfter");
      const pending = wait();
      await flush();
      append(1);
      listener.emit("another-device");
      expect(await isDone(pending)).toBe(false);
      expect(list).toHaveBeenCalledTimes(1);
      listener.emit(deviceId);
      expect(seqs(await pending)).toEqual([1]);
    });

    it("keeps waiting when what it was told about is not there", async () => {
      const pending = wait();
      await flush();
      listener.emit(deviceId);
      expect(await isDone(pending)).toBe(false);
      append(1);
      listener.emit(deviceId);
      expect(seqs(await pending)).toEqual([1]);
    });

    it("finds by itself what the listener missed", async () => {
      const pending = wait();
      await vi.advanceTimersByTimeAsync(2500);
      append(1);
      await vi.advanceTimersByTimeAsync(2499);
      expect(await isDone(pending)).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(seqs(await pending)).toEqual([1]);
    });

    it("answers empty at the deadline, with the same cursor", async () => {
      const pending = wait();
      await vi.advanceTimersByTimeAsync(9999);
      expect(await isDone(pending)).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await pending).toMatchObject({ events: [], cursor: 0 });
    });

    it("stops at once when the caller leaves", async () => {
      const gone = new AbortController();
      const list = vi.spyOn(events, "listAfter");
      const pending = wait(gone.signal);
      await vi.advanceTimersByTimeAsync(1500);
      gone.abort();
      expect(await isDone(pending)).toBe(true);
      const reads = list.mock.calls.length;
      await vi.advanceTimersByTimeAsync(10_000);
      expect(list.mock.calls.length).toBe(reads);
    });

    it("does not wait for a caller that already left", async () => {
      expect((await wait(AbortSignal.abort())).events).toEqual([]);
    });

    it("stops listening, whatever the end", async () => {
      const told = wait();
      const timedOut = wait();
      const left = new AbortController();
      const gone = wait(left.signal);
      await flush();
      expect(listener.size).toBe(3);
      left.abort();
      await gone;
      expect(listener.size).toBe(2);
      append(1);
      listener.emit(deviceId);
      await Promise.all([told, timedOut]);
      expect(listener.size).toBe(0);

      vi.spyOn(events, "listAfter").mockRejectedValue(new Error("db down"));
      await expect(
        sut.execute("a", deviceId, { cursor: 1, limit: 50, waitSeconds: 10 }),
      ).rejects.toThrow("db down");
      expect(listener.size).toBe(0);
    });

    it("does not wait to report a gap", async () => {
      append(1);
      events.purgeUpTo(deviceId, 1);
      expect((await wait()).gap).toBe(true); // no timer was advanced
    });
  });
});
