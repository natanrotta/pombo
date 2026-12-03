import type { DeviceType, MediaStatus } from "@pingo/shared-types";
import type {
  QueueFailure,
  WorkState,
} from "@shared/provider/queue-provider.interface";
import type { AvatarTarget } from "@modules/conversations/domain/provider/channel.interface";
import type {
  AvatarWork,
  MediaStoreWork,
} from "@modules/conversations/domain/value-object/media-queues";

/** The file of a message (`message_media`). */
export interface MessageMedia {
  id: string;
  accountId: string;
  deviceId: string;
  messageId: string;
  /** Of the message's chat. */
  deviceType: DeviceType;
  status: MediaStatus;
  /** Set once it is stored. */
  storageKey: string | null;
  mimeType: string | null;
  /** The upload it was sent with: the file is copied from there. */
  uploadId: string | null;
}

export interface StoredAvatar {
  storageKey: string;
  checkedAt: Date;
}

/** A file of the storage whose row went away. */
export interface StoredFileDeletion {
  id: string;
  storageKey: string;
}

/**
 * The files of the messages and the photos of the chats, kept in the storage.
 * The triggers create the rows (`message_media_create`) and record what must
 * be deleted (`stored_file_forget`); this only reads and moves them on.
 */
export interface IMessageMediaRepository {
  // ── Tenant-scoped (request-driven, R1) ──────────────────────────────────
  find(accountId: string, mediaId: string): Promise<MessageMedia | null>;
  findByMessage(
    accountId: string,
    deviceId: string,
    messageId: string,
  ): Promise<MessageMedia | null>;
  /** Of the person of a private chat, or of the group. */
  findAvatar(accountId: string, chatId: string): Promise<StoredAvatar | null>;

  // ── System-triggered (no tenant scope; never reachable from a request) ───
  /** The pending ones that no worker was told about since `before`. They then
   *  count as told. */
  claimPendingInternal(
    before: Date,
    now: Date,
    limit: number,
  ): Promise<{ mediaId: string; since: Date }[]>;
  findInternal(mediaId: string): Promise<MessageMedia | null>;
  /** Only a pending one changes. False when none did: the file is nobody's. */
  markStoredInternal(
    mediaId: string,
    stored: { storageKey: string; sizeBytes: number; mimeType: string },
    now: Date,
  ): Promise<boolean>;
  /** Only a pending one changes. */
  settleInternal(
    mediaId: string,
    status: "UNAVAILABLE" | "NOT_STORED",
  ): Promise<void>;
  /** Saves the dead letter and, when it is new, marks it FAILED. */
  failInternal(failure: QueueFailure<MediaStoreWork>): Promise<void>;
  /** A failed one becomes pending again. False when it is neither. */
  reopenInternal(mediaId: string): Promise<boolean>;
  stateInternal(mediaId: string): Promise<WorkState>;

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
  /** On the contact of a private chat, or on the group. Null: it has none.
   *  False when there is nowhere to keep it. */
  setAvatarInternal(
    chatId: string,
    storageKey: string | null,
    now: Date,
  ): Promise<boolean>;
  failAvatarInternal(failure: QueueFailure<AvatarWork>): Promise<void>;
  chatExistsInternal(chatId: string): Promise<boolean>;

  /** A file uploaded that no row took: it is deleted with the others. */
  forgetInternal(file: {
    storageKey: string;
    accountId: string;
    source: string;
  }): Promise<void>;
  /** The oldest files still to delete, but those that failed since
   *  `failedSince` (in this run). */
  listDeletionsInternal(
    limit: number,
    failedSince: Date,
  ): Promise<StoredFileDeletion[]>;
  markDeletedInternal(ids: string[], now: Date): Promise<void>;
  markFailedInternal(ids: string[], now: Date): Promise<void>;
}
