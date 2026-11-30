import type {
  DeviceEventPayloads,
  OfficialDeviceStatus,
} from "@pingo/shared-types";
import type { DeviceProps } from "@modules/devices/domain/entity/device.entity";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { mockRepliesRepository } from "@modules/replies/test/mock-replies.repository";
import { mockLoggerProvider } from "@test/mocks";
import { AnnounceWaitingChatsUseCase } from "./announce-waiting-chats.use-case";

const MINUTE = 60_000;

describe("AnnounceWaitingChatsUseCase", () => {
  const now = new Date("2025-01-01T12:00:00Z");
  const ago = (minutes: number) => new Date(now.getTime() - minutes * MINUTE);
  const logger = mockLoggerProvider();
  let devices: InMemoryDevicesRepository;
  let replies: ReturnType<typeof mockRepliesRepository>;
  let sut: AnnounceWaitingChatsUseCase;

  const addDevice = (overrides: Partial<DeviceProps> = {}): string => {
    const { id, webhooks } = devices.seed({});
    devices.patch(id, {
      status: "CONNECTED",
      lastConnectedAt: ago(60),
      waitingSince: ago(120),
      waiting: { maxChats: 10, maxWaitMinutes: 15, messagesPerChat: 15 },
      webhooks: { ...webhooks, onWaiting: "https://e.com/w" },
      ...overrides,
    });
    return id;
  };
  const checked = () => replies.announce.mock.calls.map(([id]) => id);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now });
    devices = new InMemoryDevicesRepository();
    replies = mockRepliesRepository();
    sut = new AnnounceWaitingChatsUseCase(devices, replies, logger);
  });
  afterEach(() => vi.useRealTimers());

  it.each<
    [number, number, DeviceEventPayloads["chats.waiting"]["reason"] | null]
  >([
    [9, 14, null],
    [10, 0, "chat_limit"],
    [1, 15, "wait_time"],
    [12, 30, "chat_limit"],
  ])("%i chats, the oldest for %i min: %s", async (chats, minutes, reason) => {
    const id = addDevice();
    await sut.execute();

    const [deviceId, window, decide] = replies.announce.mock.calls[0]!;
    expect([deviceId, window]).toEqual([
      id,
      { type: "WHATSAPP", since: ago(120), now },
    ]);
    expect(decide({ chats, waitingSince: ago(minutes) })).toEqual(
      reason && { reason, chats, waitingSince: ago(minutes).toISOString() },
    );
  });

  it("checks only who is on, and connected for at least a minute", async () => {
    const ready = addDevice({ lastConnectedAt: ago(1) });
    addDevice({ lastConnectedAt: ago(0.9) });
    addDevice({ status: "CONNECTING" });
    addDevice({ waitingSince: null });
    addDevice({ webhooks: devices.seed({}).webhooks });
    await sut.execute();
    expect(checked()).toEqual([ready]);
  });

  it("checks an official device only while it is active, with its own rules", async () => {
    const add = (status: OfficialDeviceStatus, waitingSince: Date | null) =>
      devices.seedOfficial({
        status,
        waitingSince,
        webhooks: {
          ...devices.seed({}).webhooks,
          onWaiting: "https://e.com/w",
        },
      }).id;
    const ready = add("ACTIVE", ago(120));
    add("ACTIVE", null);
    add("PENDING_WEBHOOK", ago(120));
    add("CREDENTIALS_INVALID", ago(120));
    add("BLOCKED", ago(120));
    await sut.execute();
    expect(replies.announce.mock.calls.map((call) => call.slice(0, 2))).toEqual(
      [[ready, { type: "WHATSAPP_OFFICIAL", since: ago(120), now }]],
    );
  });

  it("a device that fails does not stop the others", async () => {
    const ids = [addDevice(), addDevice()];
    replies.announce.mockRejectedValueOnce(new Error("database"));
    await sut.execute();
    expect(checked()).toEqual(ids);
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});
