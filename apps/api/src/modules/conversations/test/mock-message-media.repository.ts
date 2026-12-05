import type {
  IMessageMediaRepository,
  MessageMedia,
} from "@modules/conversations/domain/repository/message-media-repository.interface";

type MockOf<T> = { [K in keyof T]: ReturnType<typeof vi.fn> };

export function mockMessageMediaRepository(): MockOf<IMessageMediaRepository> {
  return {
    find: vi.fn().mockResolvedValue(null),
    findByMessage: vi.fn().mockResolvedValue(null),
    findAvatar: vi.fn().mockResolvedValue(null),
    isKeyUsed: vi.fn().mockResolvedValue(false),
    claimPendingInternal: vi.fn().mockResolvedValue([]),
    findInternal: vi.fn().mockResolvedValue(null),
    markStoredInternal: vi.fn().mockResolvedValue(true),
    settleInternal: vi.fn().mockResolvedValue(undefined),
    releaseDeletedInternal: vi.fn().mockResolvedValue([]),
    claimAvatarChecksInternal: vi.fn().mockResolvedValue([]),
    avatarTargetInternal: vi.fn().mockResolvedValue(null),
    setAvatarInternal: vi
      .fn()
      .mockResolvedValue({ saved: true, replaced: null }),
    failAvatarInternal: vi.fn().mockResolvedValue(undefined),
    chatExistsInternal: vi.fn().mockResolvedValue(true),
  };
}

export const makeMessageMedia = (
  overrides: Partial<MessageMedia> = {},
): MessageMedia => ({
  id: "message-1",
  accountId: "account-1",
  deviceId: "device-1",
  messageId: "message-1",
  deviceType: "WHATSAPP",
  status: "pending",
  storageKey: null,
  mimeType: "image/jpeg",
  ...overrides,
});
