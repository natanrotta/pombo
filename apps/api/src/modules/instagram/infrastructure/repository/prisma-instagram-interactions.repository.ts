import { randomUUID } from "node:crypto";
import { injectable } from "tsyringe";
import type {
  InstagramInteractionKind,
  InstagramPostRef,
  StoredContent,
} from "@pingo/shared-types";
import { appendDeviceEvent } from "@core/database/append-device-event";
import { recordChatActivity } from "@core/database/chat-activity";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { storedAt } from "@core/database/stored-at";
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
  SentReply,
  StartReplyData,
} from "@modules/instagram/domain/repository/instagram-interactions-repository.interface";
import { ConflictError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import {
  adoptUsernameChat,
  lockChatOf,
  lockFoundChat,
  lockUsername,
  postMessageId,
  resolveChat,
  resolveUsernameChat,
  savePostMessage,
} from "./instagram-chat.transaction";

type Tx = Prisma.TransactionClient;
type Row = Prisma.messageGetPayload<object>;
type Reply = InstagramReplyProps & { interactionId: string | null };

/** A comment or a mention of a post is a message whose id is Pingo's
 *  (`comment:…`, `mention:…`): a story mention, which comes in a direct
 *  message, has Meta's. */
const OF_A_POST = {
  content_type: { in: ["comment", "mention"] },
  OR: [
    { wa_message_id: { startsWith: "comment:" } },
    { wa_message_id: { startsWith: "mention:" } },
  ],
  // A deleted one lost what it says.
  deleted_at: null,
} satisfies Prisma.messageWhereInput;

/** An answer that Pingo sent: one typed on the Instagram app has no key. */
const AN_ANSWER = {
  type: "OUTBOUND",
  content_type: { in: ["comment", "text"] },
  idempotency_key: { not: null },
} satisfies Prisma.messageWhereInput;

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
      const rows = await prisma.message.findMany({
        where: {
          AND: [
            OF_A_POST,
            { device_id: { in: deviceIds }, type: "INBOUND" },
            // Its kind is in what it says, written by `save`: a text of the
            // person cannot look like it, since JSON escapes its quotes.
            kind === undefined
              ? {}
              : { content: { contains: `"kind":"${kind}"` } },
            before
              ? {
                  occurred_at: { lte: before.occurredAt },
                  OR: [
                    { occurred_at: { lt: before.occurredAt } },
                    { occurred_at: before.occurredAt, id: { lt: before.id } },
                  ],
                }
              : {},
          ],
        },
        orderBy: [{ occurred_at: "desc" }, { id: "desc" }],
        take: limit,
      });
      return await withReplies(rows);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async find(
    deviceId: string,
    id: string,
  ): Promise<InstagramInteraction | null> {
    const [found] = await this.findMany(deviceId, [id]);
    return found ?? null;
  }

  async findMany(
    deviceId: string,
    ids: string[],
  ): Promise<InstagramInteraction[]> {
    if (ids.length === 0) return [];
    try {
      const rows = await prisma.message.findMany({
        where: { AND: [OF_A_POST, { id: { in: ids }, device_id: deviceId }] },
      });
      return await withReplies(rows);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findReplyByKey(
    deviceId: string,
    idempotencyKey: string,
  ): Promise<Reply | null> {
    try {
      const row = await prisma.message.findUnique({
        where: {
          device_id_idempotency_key: {
            device_id: deviceId,
            idempotency_key: idempotencyKey,
          },
        },
      });
      return row && toReply(row);
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async startReply(
    target: InstagramTarget,
    data: StartReplyData,
  ): Promise<{ reply: Reply; isNew: boolean } | null> {
    const { deviceId, interactionId, idempotencyKey, now } = data;
    const id = randomUUID();
    const type = data.kind === "PUBLIC" ? "comment" : "text";
    try {
      const outcome = await prisma.$transaction(async (tx) => {
        // The chat of what it answers: one answer at a time for a comment.
        const chatId = await lockChatOf(tx, deviceId, interactionId);
        const answered =
          chatId &&
          (await tx.message.findFirst({
            where: {
              AND: [OF_A_POST, { id: interactionId, device_id: deviceId }],
            },
          }));
        if (!chatId || !answered) return "gone";
        const used = await tx.message.count({
          where: { device_id: deviceId, idempotency_key: idempotencyKey },
        });
        if (used > 0) return "used";
        if (data.kind === "PRIVATE") {
          const answers = await tx.message.count({
            where: {
              ...AN_ANSWER,
              content_type: "text",
              device_id: deviceId,
              reply_to_message_id: interactionId,
              status: { not: "FAILED" },
            },
          });
          if (answers > 0) {
            throw new ConflictError(
              "This comment cannot be answered in private any more",
              undefined,
              ErrorCodes.INSTAGRAM_REPLY_UNAVAILABLE,
            );
          }
        }
        const about = postOf(answered);
        const post: InstagramPostRef = {
          interactionId,
          kind: "COMMENT",
          ...(about.mediaId === undefined ? {} : { mediaId: about.mediaId }),
          ...(about.permalink === undefined
            ? {}
            : { permalink: about.permalink }),
          username: target.username,
        };
        const content: StoredContent =
          data.kind === "PUBLIC"
            ? { text: data.text, instagram: { post } }
            : { text: data.text };
        await tx.message.create({
          data: {
            id,
            account_id: answered.account_id,
            device_id: deviceId,
            chat_id: chatId,
            type: "OUTBOUND",
            content_type: type,
            content: JSON.stringify(content),
            idempotency_key: idempotencyKey,
            request_hash: data.requestHash,
            source: data.source,
            sent_by_user_id: data.sentByUserId,
            reply_to_message_id: interactionId,
            status: "PENDING",
            occurred_at: now,
            // The chat is locked by now.
            created_at: await storedAt(tx),
          },
        });
        await tx.$executeRaw`
          UPDATE chat
          SET last_message_at = GREATEST(last_message_at, ${now}::timestamp)
          WHERE id = ${chatId}`;
        await recordChatActivity(tx, {
          chatId,
          direction: "OUTBOUND",
          contentType: type,
          // A comment is public: it answers nobody who waits in the chat.
          waMessageId:
            data.kind === "PUBLIC" ? postMessageId("comment", "") : null,
          occurredAt: now,
        });
        return "new";
      });
      if (outcome === "gone") return null;
    } catch (error) {
      if (error instanceof ConflictError) throw error;
      if (!isKeyInUse(error)) throw mapPrismaError(error);
    }
    const reply = await this.findReplyByKey(deviceId, idempotencyKey);
    return reply && { reply, isNew: reply.id === id };
  }

  async completeReply(
    target: InstagramTarget,
    id: string,
    sent: SentReply,
    now: Date,
  ): Promise<void> {
    const { deviceId } = target;
    try {
      await prisma.$transaction(async (tx) => {
        if (sent.kind === "PUBLIC") {
          const chatId = await lockChatOf(tx, deviceId, id);
          if (!chatId) return;
          const waMessageId = postMessageId("comment", sent.commentId);
          // Meta's webhook about it came first, as a comment typed on the
          // app: this one, which knows who posted it, takes its place.
          await tx.message.deleteMany({
            where: {
              chat_id: chatId,
              wa_message_id: waMessageId,
              id: { not: id },
            },
          });
          await tx.message.update({
            where: { id },
            data: { wa_message_id: waMessageId },
          });
          await tx.message.updateMany({
            where: { id, status: "PENDING" },
            data: { status: "SERVER_ACK" },
          });
          return;
        }
        const chatId = await this.chatOfPrivateReply(tx, target, id, sent);
        if (chatId === null) return;
        const before = await tx.message.findUniqueOrThrow({
          where: { id },
          select: { wa_message_id: true },
        });
        // Its echo, when it came first, did not know who sent it.
        if (before.wa_message_id === null) {
          await tx.message.deleteMany({
            where: {
              chat_id: chatId,
              wa_message_id: sent.mid,
              id: { not: id },
            },
          });
          await tx.message.update({
            where: { id },
            data: { wa_message_id: sent.mid },
          });
        }
        // Instagram never says "delivered", only "seen": Meta accepting it is
        // as far as it goes before that.
        await tx.message.updateMany({
          where: { id, status: "PENDING" },
          data: { status: "DELIVERY_ACK", delivered_at: now },
        });
        await appendDeviceEvent(tx, deviceId, "message.sent", {
          messageId: id,
          chatId,
          chatJid: null,
          messageType: "text",
          origin: "pingo",
          outboxId: id,
        });
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async failReply(
    deviceId: string,
    id: string,
    errorReason: string | null,
    now: Date,
  ): Promise<void> {
    try {
      await prisma.$transaction(async (tx) => {
        if (!(await lockChatOf(tx, deviceId, id))) return;
        await tx.message.updateMany({
          where: { id, device_id: deviceId, status: "PENDING" },
          data: {
            status: "FAILED",
            failed_at: now,
            error_reason: errorReason ?? "unknown_error",
          },
        });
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
    const type = data.kind === "MENTION" ? "mention" : "comment";
    const waMessageId = postMessageId(type, externalId);
    const id = randomUUID();
    const post: InstagramPostRef = {
      interactionId: id,
      kind: data.kind,
      ...(data.commentId === null ? {} : { commentId: data.commentId }),
      ...(data.parentId === null ? {} : { parentId: data.parentId }),
      ...(data.mediaId === null ? {} : { mediaId: data.mediaId }),
      ...(data.permalink === null ? {} : { permalink: data.permalink }),
      ...(data.username === null ? {} : { username: data.username }),
      ...(data.productType === null ? {} : { productType: data.productType }),
    };
    const content: StoredContent = {
      ...(data.text === null ? {} : { text: data.text }),
      instagram: { post },
    };
    try {
      return await prisma.$transaction(async (tx) => {
        if (data.isOurs) {
          // Ours, posted here or on the Instagram app: an answer to a comment
          // that is in a chat goes to that chat. Nobody is told about it.
          const parent =
            data.parentId === null
              ? null
              : await lockComment(tx, deviceId, data.parentId);
          if (parent === null || (await isStored(tx, deviceId, waMessageId))) {
            return false;
          }
          const saved = await savePostMessage(tx, target, parent.chatId, {
            id,
            type: "comment",
            waMessageId,
            content,
            source: "phone",
            sentByUserId: null,
            senderId: null,
            replyToMessageId: parent.id,
            occurredAt: data.occurredAt,
          });
          return saved.isNew;
        }
        // Without who wrote it there is no chat to show it in, and nothing
        // that could be done about it.
        if (data.username === null) return false;
        // Locked: the same comment told twice waits here.
        const chatId = await resolveUsernameChat(
          tx,
          target,
          data.username,
          data.authorId,
        );
        if (await isStored(tx, deviceId, waMessageId)) return false;
        const message = await savePostMessage(tx, target, chatId, {
          id,
          type,
          waMessageId,
          content,
          source: null,
          sentByUserId: null,
          senderId: data.authorId,
          replyToMessageId: null,
          occurredAt: data.occurredAt,
        });
        if (!message.isNew) return false;
        await appendDeviceEvent(tx, deviceId, "interaction.received", {
          interactionId: message.id,
          kind: data.kind,
          mediaId: data.mediaId,
          chatId,
          messageId: message.id,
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
      const row = await prisma.message.findFirst({
        where: {
          AND: [
            OF_A_POST,
            { device_id: deviceId },
            { content: { contains: `"mediaId":${JSON.stringify(mediaId)}` } },
            { content: { contains: '"permalink":"' } },
          ],
        },
        orderBy: [{ occurred_at: "desc" }, { id: "desc" }],
      });
      return (row && postOf(row).permalink) ?? null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async existsInternal(
    deviceId: string,
    kind: InstagramInteractionKind,
    externalId: string,
  ): Promise<boolean> {
    const type = kind === "MENTION" ? "mention" : "comment";
    try {
      return await isStored(prisma, deviceId, postMessageId(type, externalId));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async isOurReplyInternal(
    deviceId: string,
    commentId: string,
  ): Promise<boolean> {
    try {
      const count = await prisma.message.count({
        where: {
          device_id: deviceId,
          wa_message_id: postMessageId("comment", commentId),
          type: "OUTBOUND",
        },
      });
      return count > 0;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  /**
   * The chat of the person when Meta said who it is: it takes over the chat
   * of the comment, which only had their username, and the answer goes there
   * with it. Otherwise the chat the answer is in. Locked.
   */
  private async chatOfPrivateReply(
    tx: Tx,
    target: InstagramTarget,
    id: string,
    { person }: { person: string | null },
  ): Promise<string | null> {
    const { deviceId } = target;
    if (person === null) return lockChatOf(tx, deviceId, id);
    const [answered] = await tx.$queryRaw<{ content: string }[]>`
      SELECT c.content FROM message r
      JOIN message c ON c.id = r.reply_to_message_id
      WHERE r.id = ${id} AND r.device_id = ${deviceId}`;
    const username = answered
      ? (contentOf(answered.content).instagram?.post?.username ?? null)
      : null;
    // The username first, as every transaction that may merge.
    if (username !== null) await lockUsername(tx, deviceId, username);
    const chat = await resolveChat(tx, target, person);
    // A chat that already knows another username is somebody else's view of
    // the person: it is left as it is.
    const [known] = await tx.$queryRaw<{ username: string | null }[]>`
      SELECT username FROM chat WHERE id = ${chat.id}`;
    const isSamePerson =
      username !== null &&
      (!known?.username ||
        known.username.toLowerCase() === username.toLowerCase());
    if (isSamePerson) {
      await adoptUsernameChat(tx, deviceId, chat.id, username);
      await tx.$executeRaw`
        UPDATE chat SET username = COALESCE(username, ${username})
        WHERE id = ${chat.id}`;
    }
    // Not merged: the answer alone moves, from the chat of the comment.
    const from = await lockChatOf(tx, deviceId, id);
    if (from === null) return null;
    if (from !== chat.id) {
      await tx.$executeRaw`
        UPDATE message SET chat_id = ${chat.id} WHERE id = ${id}`;
    }
    return chat.id;
  }
}

/** Another request saved the same key first. */
const isKeyInUse = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === "P2002";

const contentOf = (content: string): StoredContent => {
  try {
    return (JSON.parse(content) as StoredContent | null) ?? {};
  } catch {
    return {};
  }
};

const postOf = (row: Pick<Row, "content">): InstagramPostRef =>
  contentOf(row.content).instagram?.post ?? {};

const toReply = (row: Row): Reply => ({
  id: row.id,
  kind: row.content_type === "comment" ? "PUBLIC" : "PRIVATE",
  text: contentOf(row.content).text ?? "",
  // Only a person or a token answers: never "phone".
  source: (row.source ?? "api") as InstagramReplyProps["source"],
  status: row.status ?? "PENDING",
  requestHash: row.request_hash ?? "",
  errorReason: row.error_reason,
  createdAt: row.created_at,
  // Another kind of send that used the key answers nothing.
  interactionId:
    row.type === "OUTBOUND" &&
    (row.content_type === "comment" || row.content_type === "text") &&
    row.outgoing === null
      ? row.reply_to_message_id
      : null,
});

const toEntity = (row: Row, replies: Row[]): InstagramInteraction => {
  const content = contentOf(row.content);
  const post = content.instagram?.post ?? {};
  return new InstagramInteraction({
    id: row.id,
    deviceId: row.device_id,
    kind: post.kind ?? (row.content_type === "mention" ? "MENTION" : "COMMENT"),
    commentId: post.commentId ?? null,
    mediaId: post.mediaId ?? null,
    parentId: post.parentId ?? null,
    username: post.username ?? null,
    text: content.text ?? null,
    permalink: post.permalink ?? null,
    isOurs: row.type === "OUTBOUND",
    occurredAt: row.occurred_at,
    replies: replies.map(toReply),
    messageId: row.id,
    chatId: row.chat_id,
  });
};

/** Each with the answers Pingo sent to it, oldest first. */
async function withReplies(rows: Row[]): Promise<InstagramInteraction[]> {
  if (rows.length === 0) return [];
  const replies = await prisma.message.findMany({
    where: {
      ...AN_ANSWER,
      device_id: { in: [...new Set(rows.map((row) => row.device_id))] },
      reply_to_message_id: { in: rows.map((row) => row.id) },
    },
    orderBy: [{ created_at: "asc" }, { id: "asc" }],
  });
  return rows.map((row) =>
    toEntity(
      row,
      replies.filter((reply) => reply.reply_to_message_id === row.id),
    ),
  );
}

/** Whether the device already has this comment or mention, in any chat. */
async function isStored(
  db: Tx | typeof prisma,
  deviceId: string,
  waMessageId: string,
): Promise<boolean> {
  const count = await db.message.count({
    where: { device_id: deviceId, wa_message_id: waMessageId },
  });
  return count > 0;
}

/** The message of a comment and its chat, locked; null when it is not here. */
async function lockComment(
  tx: Tx,
  deviceId: string,
  commentId: string,
): Promise<{ id: string; chatId: string } | null> {
  const waMessageId = postMessageId("comment", commentId);
  const find = async () => {
    const [row] = await tx.$queryRaw<{ id: string; chat_id: string }[]>`
      SELECT id, chat_id FROM message
      WHERE device_id = ${deviceId} AND wa_message_id = ${waMessageId}
      LIMIT 1`;
    return row ?? null;
  };
  const chatId = await lockFoundChat(
    tx,
    deviceId,
    async () => (await find())?.chat_id ?? null,
  );
  const found = chatId === null ? null : await find();
  return found && { id: found.id, chatId: found.chat_id };
}
