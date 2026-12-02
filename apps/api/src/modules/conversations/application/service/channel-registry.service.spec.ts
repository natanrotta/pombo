import { Readable } from "node:stream";
import type { DeviceType } from "@pingo/shared-types";
import type {
  ChannelSendInput,
  IChannel,
} from "@modules/conversations/domain/provider/channel.interface";
import { ErrorCodes } from "@shared/error/error-codes";
import { ChannelRegistry } from "./channel-registry.service";

const channel = (
  type: DeviceType,
): IChannel & { send: ReturnType<typeof vi.fn> } => ({
  type,
  send: vi.fn().mockResolvedValue({ messageId: "m", status: "PENDING" }),
  markRead: vi.fn().mockResolvedValue({ read: 1 }),
  downloadMedia: vi.fn().mockResolvedValue({
    body: Readable.from([]),
    mimeType: "image/png",
    fileName: null,
  }),
});

const input = (message: ChannelSendInput["message"]): ChannelSendInput => ({
  accountId: "a",
  deviceId: "d",
  to: "9@lid",
  message,
  source: "api",
  idempotencyKey: "12345678",
  allowedRecipients: [],
  allowMediaUrls: false,
});

describe("ChannelRegistry", () => {
  const whatsapp = channel("WHATSAPP");
  const official = channel("WHATSAPP_OFFICIAL");
  const registry = new ChannelRegistry([whatsapp, official]);

  beforeEach(() => vi.clearAllMocks());

  it("knows which channels fetch photos", () => {
    const instagram = {
      ...channel("INSTAGRAM"),
      fetchAvatar: vi.fn().mockResolvedValue(null),
    };
    expect(new ChannelRegistry([whatsapp, instagram]).withAvatars()).toEqual([
      "INSTAGRAM",
    ]);
    expect(registry.withAvatars()).toEqual([]);
  });

  it("picks the channel of the device's type", () => {
    expect(registry.for("WHATSAPP")).toBe(whatsapp);
    expect(registry.for("WHATSAPP_OFFICIAL")).toBe(official);
  });

  it("refuses a type no module registered", () => {
    expect(() => registry.for("INSTAGRAM")).toThrow(
      expect.objectContaining({ code: ErrorCodes.CHANNEL_NOT_SUPPORTED }),
    );
  });

  it("sends what the channel can send", async () => {
    const text = input({ type: "text", text: "oi" });
    await registry.send("WHATSAPP_OFFICIAL", text);
    expect(official.send).toHaveBeenCalledWith(text);
  });

  it.each<[DeviceType, ChannelSendInput["message"]]>([
    [
      "WHATSAPP_OFFICIAL",
      { type: "reaction", emoji: "👍", targetMessageId: "x" },
    ],
    ["WHATSAPP_OFFICIAL", { type: "video", mediaUrl: "https://e.com/a.mp4" }],
  ])(
    "refuses in %s a %j, without calling the channel",
    async (type, message) => {
      await expect(registry.send(type, input(message))).rejects.toMatchObject({
        code: ErrorCodes.CHANNEL_NOT_SUPPORTED,
      });
      expect(official.send).not.toHaveBeenCalled();
    },
  );

  it("describes what each type can do", () => {
    expect(registry.capabilities("WHATSAPP")).toMatchObject({
      chatKey: "jid",
      groups: true,
      serviceWindowHours: null,
    });
    expect(registry.capabilities("INSTAGRAM")).toMatchObject({
      chatKey: "id",
      comments: true,
      serviceWindowHours: 24,
    });
  });
});
