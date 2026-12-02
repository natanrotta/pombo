import { injectable } from "tsyringe";
import type {
  InstagramInteractionKind,
  InstagramPostRef,
  MessageStatus,
  StoredContent,
} from "@pingo/shared-types";
import { appendDeviceEvent } from "@core/database/append-device-event";
import { deleteInBatches } from "@core/database/delete-in-batches";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { toMessageStatus } from "@core/database/prisma/message-status";
import { Prisma } from "@generated/prisma/client";
import {
  InstagramInteraction,
  type InstagramReplyProps,
} from "@modules/instagram/domain/entity/instagram-interaction.entity";
import type { InstagramTarget } from "@modules/instagram/domain/repository/instagram-accounts-repository.interface";
import type {
  IInstagramInteractionsRepository,
  InteractionPosition,
  SaveInteractionData,
  StartReplyData,
} from "@modules/instagram/domain/repository/instagram-interactions-repository.interface";
import { ConflictError } from "@shared/error";
import {
  lockFoundChat,
  postMessageId,
  resolveUsernameChat,
  savePostMessage,
} from "./instagram-chat.transaction";
import { ErrorCodes } from "@shared/error/error-codes";

const WITH_REPLIES = {
  replies: { orderBy: { created_at: "asc" } },
  message: { select: { chat_id: true } },
} as const satisfies Prisma.instagram_interactionInclude;

type Row = Prisma.instagram_interactionGetPayload<{
  include: typeof WITH_REPLIES;
}>;
type ReplyRow = Row["replies"][number];

@injectable()
export class PrismaInstagramInteractionsRepository implements IInstagramInteractionsRepository {
  async list(
    deviceIds: string[],
    filter: {
      kind?: InstagramInteractionKind | undefined;
      before?: InteractionPosition | undefined;
      limit: number;
    },
  ): Promise<InstagramInteraction[]> {
    const { kind, before, limit } = filter;
    try {
      const rows = await prisma.instagram_interaction.findMany({
        where: {
          device_id: { in: deviceIds },
          is_ours: false,
          ...(kind === undefined ? {} : { kind }),
          ...(before
            ? {
                occurred_at: { lte: before.occurredAt },
                OR: [
                  { occurred_at: { lt: before.occurredAt } },
                  { occurred_at: before.occurredAt, id: { lt: before.id } },
                ],
              }
            : {}),
        },
        include: WITH_REPLIES,
        orderBy: [{ occurred_at: "desc" }, { id: "desc" }],
        take: limit,
      });
      return rows.map(toEntity);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async find(
    deviceId: string,
    id: string,
  ): Promise<InstagramInteraction | null> {
    try {
      const row = await prisma.instagram_interaction.findFirst({
        where: { id, device_id: deviceId },
        include: WITH_REPLIES,
      });
      return row && toEntity(row);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findMany(
    deviceId: string,
    ids: string[],
  ): Promise<InstagramInteraction[]> {
    if (ids.length === 0) return [];
    try {
      const rows = await prisma.instagram_interaction.findMany({
        where: { id: { in: ids }, device_id: deviceId },
        include: WITH_REPLIES,
      });
      return rows.map(toEntity);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async setHidden(
    deviceId: string,
    id: string,
    hidden: boolean,
  ): Promise<void> {
    try {
      await prisma.instagram_interaction.updateMany({
        where: { id, device_id: deviceId },
        data: { is_hidden: hidden },
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findReplyByKey(
    deviceId: string,
    idempotencyKey: string,
  ): Promise<(InstagramReplyProps & { interactionId: string }) | null> {
    try {
      const row = await prisma.instagram_interaction_reply.findUnique({
        where: {
          device_id_idempotency_key: {
            device_id: deviceId,
            idempotency_key: idempotencyKey,
          },
        },
      });
      return row && { ...toReply(row), interactionId: row.interaction_id };
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async startReply(
    data: StartReplyData,
  ): Promise<{ reply: InstagramReplyProps; isNew: boolean }> {
    const key = {
      device_id: data.deviceId,
      idempotency_key: data.idempotencyKey,
    };
    try {
      const row = await prisma.instagram_interaction_reply.create({
        data: {
          ...key,
          interaction_id: data.interactionId,
          kind: data.kind,
          request_hash: data.requestHash,
          text: data.text,
          source: data.source,
          sent_by_user_id: data.sentByUserId,
        },
      });
      return { reply: toReply(row), isNew: true };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const existing = await prisma.instagram_interaction_reply
          .findUnique({ where: { device_id_idempotency_key: key } })
          .catch((cause: unknown) => {
            throw mapPrismaError(cause);
          });
        if (existing) return { reply: toReply(existing), isNew: false };
        // The other unique one: this comment has its private answer.
        throw new ConflictError(
          "This comment cannot be answered in private any more",
          undefined,
          ErrorCodes.INSTAGRAM_REPLY_UNAVAILABLE,
        );
      }
      throw mapPrismaError(error);
    }
  }

  async finishReply(
    id: string,
    result: {
      status: MessageStatus;
      externalId: string | null;
      errorReason: string | null;
    },
  ): Promise<void> {
    try {
      await prisma.instagram_interaction_reply.update({
        where: { id },
        data: {
          status: result.status,
          external_id: result.externalId,
          error_reason: result.errorReason,
        },
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async save(
    target: InstagramTarget,
    data: SaveInteractionData,
  ): Promise<boolean> {
    const { deviceId } = target;
    const externalId = data.commentId ?? `media:${data.mediaId ?? ""}`;
    try {
      return await prisma.$transaction(async (tx) => {
        const [saved] = await tx.$queryRaw<{ id: string }[]>`
          INSERT INTO instagram_interaction
            (id, device_id, kind, external_id, comment_id, media_id, parent_id,
             author_id, username, text, permalink, is_ours, occurred_at,
             updated_at)
          VALUES
            (gen_random_uuid()::text, ${deviceId},
             ${data.kind}::instagram_interaction_kind, ${externalId},
             ${data.commentId}, ${data.mediaId}, ${data.parentId},
             ${data.authorId}, ${data.username}, ${data.text},
             ${data.permalink}, ${data.isOurs}, ${data.occurredAt}, now())
          ON CONFLICT (device_id, kind, external_id) DO NOTHING
          RETURNING id`;
        if (!saved) return false;
        const type = data.kind === "MENTION" ? "mention" : "comment";
        const post: InstagramPostRef = {
          interactionId: saved.id,
          kind: data.kind,
          ...(data.mediaId === null ? {} : { mediaId: data.mediaId }),
          ...(data.permalink === null ? {} : { permalink: data.permalink }),
          ...(data.username === null ? {} : { username: data.username }),
          ...(data.productType === null
            ? {}
            : { productType: data.productType }),
        };
        const content: StoredContent = {
          ...(data.text === null ? {} : { text: data.text }),
          instagram: { post },
        };
        const waMessageId = postMessageId(type, externalId);

        if (data.isOurs) {
          // Ours, posted here or on the Instagram app: an answer to a comment
          // that is in a chat goes to that chat. Nobody is told about it.
          const chatId =
            data.parentId === null
              ? null
              : await lockChatOfComment(tx, deviceId, data.parentId);
          if (chatId === null) return true;
          const message = await savePostMessage(tx, target, chatId, {
            type: "comment",
            waMessageId,
            content,
            source: "phone",
            sentByUserId: null,
            occurredAt: data.occurredAt,
          });
          await linkMessage(tx, saved.id, message.id);
          return true;
        }

        let chatId: string | null = null;
        let messageId: string | null = null;
        if (data.username !== null) {
          chatId = await resolveUsernameChat(tx, target, data.username);
          const message = await savePostMessage(tx, target, chatId, {
            type,
            waMessageId,
            content,
            source: null,
            sentByUserId: null,
            occurredAt: data.occurredAt,
          });
          messageId = message.id;
          await linkMessage(tx, saved.id, messageId);
        }
        await appendDeviceEvent(tx, deviceId, "interaction.received", {
          interactionId: saved.id,
          kind: data.kind,
          mediaId: data.mediaId,
          chatId,
          messageId,
        });
        return true;
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findPermalinkInternal(
    deviceId: string,
    mediaId: string,
  ): Promise<string | null> {
    try {
      const row = await prisma.instagram_interaction.findFirst({
        where: {
          device_id: deviceId,
          media_id: mediaId,
          permalink: { not: null },
        },
        select: { permalink: true },
      });
      return row?.permalink ?? null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async existsInternal(
    deviceId: string,
    kind: InstagramInteractionKind,
    externalId: string,
  ): Promise<boolean> {
    try {
      const count = await prisma.instagram_interaction.count({
        where: { device_id: deviceId, kind, external_id: externalId },
      });
      return count > 0;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async isOurReplyInternal(
    deviceId: string,
    commentId: string,
  ): Promise<boolean> {
    try {
      const count = await prisma.instagram_interaction_reply.count({
        where: { device_id: deviceId, external_id: commentId },
      });
      return count > 0;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async settleStaleRepliesInternal(before: Date): Promise<number> {
    try {
      const { count } = await prisma.instagram_interaction_reply.updateMany({
        where: { status: "SENDING", created_at: { lt: before } },
        data: { status: "UNCERTAIN" },
      });
      return count;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async purge(before: Date): Promise<number> {
    try {
      return await deleteInBatches((limit) =>
        prisma.instagram_interaction.deleteMany({
          where: { created_at: { lt: before } },
          limit,
        }),
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }
}

const toReply = (row: ReplyRow): InstagramReplyProps => ({
  id: row.id,
  kind: row.kind,
  text: row.text,
  // Only a person or a token answers: never "phone".
  source: row.source as InstagramReplyProps["source"],
  status: toMessageStatus(row.status),
  requestHash: row.request_hash,
  errorReason: row.error_reason,
  createdAt: row.created_at,
});

const toEntity = (row: Row): InstagramInteraction =>
  new InstagramInteraction({
    id: row.id,
    deviceId: row.device_id,
    kind: row.kind,
    commentId: row.comment_id,
    mediaId: row.media_id,
    parentId: row.parent_id,
    username: row.username,
    text: row.text,
    permalink: row.permalink,
    isOurs: row.is_ours,
    isHidden: row.is_hidden,
    occurredAt: row.occurred_at,
    replies: row.replies.map(toReply),
    messageId: row.message_id,
    chatId: row.message?.chat_id ?? null,
  });

/** The chat of the message of a comment, locked; null when it has none. */
async function lockChatOfComment(
  tx: Prisma.TransactionClient,
  deviceId: string,
  commentId: string,
): Promise<string | null> {
  return lockFoundChat(tx, deviceId, async () => {
    const [row] = await tx.$queryRaw<{ chat_id: string }[]>`
      SELECT m.chat_id FROM instagram_interaction i
      JOIN message m ON m.id = i.message_id
      WHERE i.device_id = ${deviceId}
        AND i.comment_id = ${commentId}
        AND i.kind IN ('COMMENT', 'LIVE_COMMENT')
      LIMIT 1`;
    return row?.chat_id ?? null;
  });
}

/** A message that another comment already has stays with it. */
async function linkMessage(
  tx: Prisma.TransactionClient,
  interactionId: string,
  messageId: string,
): Promise<void> {
  await tx.$executeRaw`
    UPDATE instagram_interaction SET message_id = ${messageId}
    WHERE id = ${interactionId}
      AND NOT EXISTS (
        SELECT 1 FROM instagram_interaction WHERE message_id = ${messageId})`;
}
