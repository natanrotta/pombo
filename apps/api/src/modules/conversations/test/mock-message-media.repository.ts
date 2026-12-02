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
    claimPendingInternal: vi.fn().mockResolvedValue([]),
    findInternal: vi.fn().mockResolvedValue(null),
    markStoredInternal: vi.fn().mockResolvedValue(true),
    settleInternal: vi.fn().mockResolvedValue(undefined),
    failInternal: vi.fn().mockResolvedValue(undefined),
    reopenInternal: vi.fn().mockResolvedValue(true),
    stateInternal: vi.fn().mockResolvedValue("pending"),
    claimAvatarChecksInternal: vi.fn().mockResolvedValue([]),
    avatarTargetInternal: vi.fn().mockResolvedValue(null),
    setAvatarInternal: vi.fn().mockResolvedValue(true),
    failAvatarInternal: vi.fn().mockResolvedValue(undefined),
    chatExistsInternal: vi.fn().mockResolvedValue(true),
    listDeletionsInternal: vi.fn().mockResolvedValue([]),
    forgetInternal: vi.fn().mockResolvedValue(undefined),
    markDeletedInternal: vi.fn().mockResolvedValue(undefined),
    markFailedInternal: vi.fn().mockResolvedValue(undefined),
  };
}

export const makeMessageMedia = (
  overrides: Partial<MessageMedia> = {},
): MessageMedia => ({
  id: "media-1",
  accountId: "account-1",
  deviceId: "device-1",
  messageId: "message-1",
  deviceType: "WHATSAPP",
  status: "pending",
  storageKey: null,
  mimeType: "image/jpeg",
  uploadId: null,
  ...overrides,
});
