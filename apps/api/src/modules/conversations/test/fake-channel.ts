import { Readable } from "node:stream";
import type { DeviceType } from "@pingo/shared-types";
import type { IChannel } from "@modules/conversations/domain/provider/channel.interface";

export type FakeChannel = IChannel & {
  send: ReturnType<typeof vi.fn>;
  markRead: ReturnType<typeof vi.fn>;
  findSent: ReturnType<typeof vi.fn>;
  resend: ReturnType<typeof vi.fn>;
};

/** A channel of a type that records what it was asked to do. */
export const fakeChannel = (type: DeviceType): FakeChannel => ({
  type,
  send: vi.fn().mockResolvedValue({ messageId: "sent-1", status: "PENDING" }),
  markRead: vi.fn().mockResolvedValue({ read: 1 }),
  findSent: vi.fn(),
  resend: vi.fn().mockResolvedValue({ messageId: "sent-2", status: "PENDING" }),
  downloadMedia: vi.fn().mockResolvedValue({
    body: Readable.from([]),
    mimeType: "image/png",
    fileName: null,
  }),
});
