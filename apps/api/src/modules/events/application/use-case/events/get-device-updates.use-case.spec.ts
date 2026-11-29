import { GetDeviceUpdatesUseCase } from "./get-device-updates.use-case";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { InMemoryDeviceEventsRepository } from "@modules/events/test/in-memory-device-events.repository";
import { ErrorCodes } from "@shared/error/error-codes";

describe("GetDeviceUpdatesUseCase", () => {
  let events: InMemoryDeviceEventsRepository;
  let conversations: InMemoryConversationsRepository;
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
    const devices = new InMemoryDevicesRepository();
    events = new InMemoryDeviceEventsRepository();
    conversations = new InMemoryConversationsRepository();
    sut = new GetDeviceUpdatesUseCase(devices, events, conversations);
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

    it("answers as soon as something happens", async () => {
      const pending = wait();
      await vi.advanceTimersByTimeAsync(2500);
      append(1);
      await vi.advanceTimersByTimeAsync(1000);
      expect(seqs(await pending)).toEqual([1]);
    });

    it("answers empty at the deadline, with the same cursor", async () => {
      const pending = wait();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await pending).toMatchObject({ events: [], cursor: 0 });
    });

    it("stops reading when the caller leaves", async () => {
      const gone = new AbortController();
      const list = vi.spyOn(events, "listAfter");
      const pending = wait(gone.signal);
      await vi.advanceTimersByTimeAsync(1500);
      gone.abort();
      await vi.advanceTimersByTimeAsync(1000);
      await pending;
      const reads = list.mock.calls.length;
      await vi.advanceTimersByTimeAsync(10_000);
      expect(list.mock.calls.length).toBe(reads);
    });

    it("does not wait to report a gap", async () => {
      append(1);
      events.purgeUpTo(deviceId, 1);
      expect((await wait()).gap).toBe(true); // no timer was advanced
    });
  });
});
