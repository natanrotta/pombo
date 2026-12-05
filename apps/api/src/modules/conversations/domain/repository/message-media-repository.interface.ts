import type { DeviceType, MediaStatus } from "@pingo/shared-types";
import type { QueueFailure } from "@shared/provider/queue-provider.interface";
import type { AvatarTarget } from "@modules/conversations/domain/provider/channel.interface";
import type { AvatarWork } from "@modules/conversations/domain/value-object/media-queues";

/** The file of a message: columns of the message itself, so its id is the
 *  message's. */
export interface MessageMedia {
  /** The message. */
  id: string;
  accountId: string;
  deviceId: string;
  messageId: string;
  /** Of the message's chat. */
  deviceType: DeviceType;
  status: MediaStatus;
  /** Set while the file is in the storage. */
  storageKey: string | null;
  mimeType: string | null;
}

export interface StoredAvatar {
  storageKey: string;
  checkedAt: Date;
}

/** A file the media loop took: `attempts` counts this one. */
export interface ClaimedMedia {
  messageId: string;
  attempts: number;
}

/**
 * The files of the messages and the photos of the chats, kept in the storage.
 * Whoever inserts a message with media says that its file is pending
 * (`message.media_status`); the media loop copies it, and deletes the file of
 * a message that was deleted.
 */
export interface IMessageMediaRepository {
  // ── Tenant-scoped (request-driven, R1) ──────────────────────────────────
  /** By the id of its message. Null for a message without media. */
  find(accountId: string, messageId: string): Promise<MessageMedia | null>;
  findByMessage(
    accountId: string,
    deviceId: string,
    messageId: string,
  ): Promise<MessageMedia | null>;
  /** Of the person of a private chat, or of the group. */
  findAvatar(accountId: string, chatId: string): Promise<StoredAvatar | null>;
  /** Whether a message of the account has this file. */
  isKeyUsed(accountId: string, storageKey: string): Promise<boolean>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  /**
   * The pending files that are due, each locked while it is taken
   * (`FOR UPDATE SKIP LOCKED`), so two processes never get the same. Taking
   * one counts an attempt and sets when it may be tried again (`retryAt`):
   * a process that dies leaves it to the next round.
   */
  claimPendingInternal(
    now: Date,
    limit: number,
    retryAt: (attempts: number) => Date,
  ): Promise<ClaimedMedia[]>;
  findInternal(messageId: string): Promise<MessageMedia | null>;
  /** Only a pending one of a message that was not deleted changes. False when
   *  none did: the file is nobody's. */
  markStoredInternal(
    messageId: string,
    stored: { storageKey: string; sizeBytes: number; mimeType: string },
  ): Promise<boolean>;
  /** Only a pending one changes. FAILED: it was tried enough. */
  settleInternal(
    messageId: string,
    status: "UNAVAILABLE" | "NOT_STORED" | "FAILED",
  ): Promise<void>;
  /**
   * The messages that were deleted (for everybody, or only in Pingo) lose
   * their files: the rows are cleared, and the keys that no other message has
   * are returned, for the caller to delete from the storage. A deleted one
   * whose file was still pending is settled too.
   */
  releaseDeletedInternal(limit: number): Promise<string[]>;

  /** The chats of these types whose photo was not asked for since `before`.
   *  They then count as asked. */
  claimAvatarChecksInternal(
    types: DeviceType[],
    before: Date,
    now: Date,
    limit: number,
  ): Promise<string[]>;
  avatarTargetInternal(
    chatId: string,
  ): Promise<(AvatarTarget & { deviceType: DeviceType }) | null>;
  /** On the chat, of a person or of a group. Null: it has none. `saved` is
   *  false when there is nowhere to keep it; `replaced` is the key it had
   *  before, whose file is the caller's to delete. */
  setAvatarInternal(
    chatId: string,
    storageKey: string | null,
    now: Date,
  ): Promise<{ saved: boolean; replaced: string | null }>;
  failAvatarInternal(failure: QueueFailure<AvatarWork>): Promise<void>;
  chatExistsInternal(chatId: string): Promise<boolean>;
}
