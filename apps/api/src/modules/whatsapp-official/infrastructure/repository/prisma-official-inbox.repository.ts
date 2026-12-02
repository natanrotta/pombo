import { randomUUID } from "node:crypto";
import { injectable } from "tsyringe";
import { metaErrorRule } from "@pingo/shared-types";
import type { MessageErrorDTO } from "@pingo/shared-types";
import { appendDeviceEvent } from "@core/database/append-device-event";
import { deleteInBatches } from "@core/database/delete-in-batches";
import { carrierStatus } from "@core/database/reaction-carrier";
import { prisma } from "@core/database/prisma/prisma-client";
import { mapPrismaError } from "@core/database/prisma/prisma-error-mapper";
import { recordDeadLetter } from "@core/database/record-dead-letter";
import {
  saveMessageReaction,
  settlePersonReactor,
} from "@core/database/save-message-reaction";
import type {
  message_status as Status,
  Prisma,
} from "@generated/prisma/client";
import type { OfficialTarget } from "@modules/whatsapp-official/domain/repository/official-accounts-repository.interface";
import type {
  IdentityChange,
  InboundMessage,
  InboundReaction,
  IOfficialInboxRepository,
  StatusUpdate,
  StoredMetaError,
} from "@modules/whatsapp-official/domain/repository/official-inbox-repository.interface";
import type { WebhookEventWork } from "@modules/whatsapp-official/domain/value-object/official-queues";
import { parseJson } from "@shared/util/parse-json";
import type {
  QueueFailure,
  WorkState,
} from "@shared/provider/queue-provider.interface";
import {
  closeWindow,
  lockChatOf,
  resolveChat,
} from "./official-chat.transaction";

const WINDOW_MS = 24 * 60 * 60 * 1000;

/** How far each state is. The two that are missing never change by themselves. */
const RANK: Record<Status, number> = {
  HELD: 0,
  PENDING: 0,
  SENDING: 1,
  UNCERTAIN: 1,
  SERVER_ACK: 2,
  DELIVERY_ACK: 3,
  READ: 4,
  PLAYED: 5,
  FAILED: 0,
};

/** A message that was delivered did not fail, whatever comes later. And one that
 *  failed only leaves that state when somebody got it. */
function canMove(from: Status, to: Status): boolean {
  if (to === "FAILED")
    return from !== "FAILED" && RANK[from] < RANK.DELIVERY_ACK;
  if (from === "FAILED") return RANK[to] >= RANK.DELIVERY_ACK;
  return RANK[to] > RANK[from];
}

/** Something of the person arrived: the chat moves up and, unless it was a
 *  notice, the 24 h window opens. Meta's time, so a late delivery never gives
 *  more than 24 h. GREATEST ignores the nulls, and makes the order irrelevant. */
async function touchChat(
  tx: Prisma.TransactionClient,
  chatId: string,
  occurredAt: Date,
  opensWindow: boolean,
): Promise<void> {
  const closesAt = opensWindow
    ? new Date(occurredAt.getTime() + WINDOW_MS)
    : null;
  const inboundAt = opensWindow ? occurredAt : null;
  await tx.$executeRaw`
    UPDATE chat SET
      last_message_at = GREATEST(last_message_at, ${occurredAt}::timestamp),
      last_inbound_at = GREATEST(last_inbound_at, ${inboundAt}::timestamp),
      close_window_at = GREATEST(close_window_at, ${closesAt}::timestamp)
    WHERE id = ${chatId}`;
}

/** The error for who is told about it. */
export const toErrorDTO = (error: StoredMetaError): MessageErrorDTO => ({
  ...error,
  action:
    error.reason === "expired" || error.reason === "unreadable"
      ? null
      : (metaErrorRule(error.reason).action ?? null),
});

@injectable()
export class PrismaOfficialInboxRepository implements IOfficialInboxRepository {
  async saveEvent(bodyHash: string, payload: string): Promise<string | null> {
    const id = randomUUID();
    try {
      const { count } = await prisma.whatsapp_official_webhook_event.createMany(
        {
          data: [
            {
              id,
              body_sha256: bodyHash,
              payload,
            },
          ],
          skipDuplicates: true,
        },
      );
      return count > 0 ? id : null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findPendingEvent(
    eventId: string,
  ): Promise<{ payload: string; receivedAt: Date } | null> {
    try {
      const row = await prisma.whatsapp_official_webhook_event.findFirst({
        where: { id: eventId, status: "PENDING" },
      });
      return (
        row && {
          payload: row.payload,
          receivedAt: row.received_at,
        }
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async completeEvent(eventId: string, now: Date): Promise<void> {
    try {
      await prisma.whatsapp_official_webhook_event.updateMany({
        where: { id: eventId, status: "PENDING" },
        data: { status: "DONE", processed_at: now },
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async claimPendingEvents(
    before: Date,
    now: Date,
    limit: number,
  ): Promise<{ eventId: string; receivedAt: Date }[]> {
    try {
      const rows = await prisma.$queryRaw<{ id: string; received_at: Date }[]>`
        UPDATE whatsapp_official_webhook_event SET announced_at = ${now}
        WHERE id IN (
          SELECT id FROM whatsapp_official_webhook_event
          WHERE status = 'PENDING' AND announced_at < ${before}
          ORDER BY announced_at
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED)
        RETURNING id, received_at`;
      return rows.map((row) => ({
        eventId: row.id,
        receivedAt: row.received_at,
      }));
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async failEvent(failure: QueueFailure<WebhookEventWork>): Promise<void> {
    try {
      await prisma.$transaction(async (tx) => {
        const isNew = await recordDeadLetter(tx, failure);
        if (!isNew || !failure.work) return;
        await tx.whatsapp_official_webhook_event.updateMany({
          where: { id: failure.work.eventId, status: "PENDING" },
          data: { status: "FAILED" },
        });
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async reopenEvent(eventId: string, now: Date): Promise<boolean> {
    try {
      const { count } = await prisma.whatsapp_official_webhook_event.updateMany(
        {
          where: { id: eventId, status: { in: ["PENDING", "FAILED"] } },
          // Counted again from now, or it could be stuck at once.
          data: { status: "PENDING", announced_at: now, received_at: now },
        },
      );
      return count > 0;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async eventState(eventId: string): Promise<WorkState> {
    try {
      const row = await prisma.whatsapp_official_webhook_event.findUnique({
        where: { id: eventId },
        select: { status: true },
      });
      if (!row) return "gone";
      return ({ PENDING: "pending", DONE: "done", FAILED: "failed" } as const)[
        row.status
      ];
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async purgeEvents(before: Date, failedBefore: Date): Promise<number> {
    try {
      return await deleteInBatches((limit) =>
        prisma.whatsapp_official_webhook_event.deleteMany({
          where: {
            OR: [
              { status: "DONE", received_at: { lt: before } },
              { status: "FAILED", received_at: { lt: failedBefore } },
            ],
          },
          limit,
        }),
      );
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async saveInbound(
    target: OfficialTarget,
    message: InboundMessage,
  ): Promise<void> {
    const { accountId, deviceId } = target;
    const { error, occurredAt } = message;
    const content = JSON.stringify(message.content);
    const raw = JSON.stringify(message.raw);
    try {
      await prisma.$transaction(async (tx) => {
        const chatId = await resolveChat(tx, target, message.from, {
          seenAt: occurredAt,
        });
        const [saved] = await tx.$queryRaw<{ id: string; chat_id: string }[]>`
          INSERT INTO message
            (id, account_id, device_id, chat_id, type, content_type,
             content, raw, has_media, media_mime_type,
             wa_message_id, sender_name, reply_to_message_id, is_forwarded,
             occurred_at, error_code, error_reason, error_details)
          VALUES
            (${randomUUID()}, ${accountId}, ${deviceId}, ${chatId}, 'INBOUND',
             ${message.type}::message_content_type, ${content}, ${raw},
             ${message.media !== null}, ${message.media?.mimeType ?? null},
             ${message.waMessageId}, ${message.from.name ?? null},
             (SELECT id FROM message
              WHERE chat_id = ${chatId}
                AND wa_message_id = ${message.replyToWaMessageId}),
             ${message.isForwarded}, ${occurredAt},
             ${error?.code ?? null}, ${error?.reason ?? null},
             ${error?.details ?? null})
          ON CONFLICT (chat_id, wa_message_id) DO NOTHING
          RETURNING id, chat_id`;
        // Meta sent it again: whatever it changed, it already did.
        if (!saved) return;

        await touchChat(tx, saved.chat_id, occurredAt, message.opensWindow);
        await appendDeviceEvent(tx, deviceId, "message.received", {
          messageId: saved.id,
          chatId: saved.chat_id,
          chatJid: null,
          messageType: message.type,
        });
      });
    } catch (cause) {
      throw mapPrismaError(cause);
    }
  }

  async saveReaction(
    target: OfficialTarget,
    reaction: InboundReaction,
  ): Promise<void> {
    const { from, occurredAt } = reaction;
    try {
      await prisma.$transaction(async (tx) => {
        const chatId = await resolveChat(tx, target, from, {
          seenAt: occurredAt,
        });
        // As before it stopped being a message: it is something the person did,
        // so it opens the window and moves the chat up, but it is no preview.
        await touchChat(tx, chatId, occurredAt, true);
        // The chat is one person, whichever id Meta gave this time: who
        // reacted is the id the chat has now (as the migration that moved the
        // old reactions took it), and the rows of an id it had before follow.
        const [chat] = await tx.$queryRaw<{ person: string }[]>`
          SELECT COALESCE(bsuid, phone, id) AS person FROM chat
          WHERE id = ${chatId}`;
        const reactor = chat?.person ?? chatId;
        await settlePersonReactor(tx, chatId, reactor);
        await saveMessageReaction(tx, {
          accountId: target.accountId,
          deviceId: target.deviceId,
          chatId,
          chatJid: null,
          targetWaMessageId: reaction.targetWaMessageId,
          reactor,
          fromMe: false,
          sender: from.bsuid ?? from.phone,
          senderName: from.name ?? null,
          emoji: reaction.emoji,
          occurredAt,
        });
      });
    } catch (cause) {
      throw mapPrismaError(cause);
    }
  }

  async applyStatus(deviceId: string, update: StatusUpdate): Promise<boolean> {
    const { status: to, occurredAt, error } = update;
    try {
      return await prisma.$transaction(async (tx) => {
        const found = await this.findSent(tx, deviceId, update);
        if (!found) return false;
        // Only Meta knows the id of somebody we wrote to first.
        const chatId = update.to
          ? await this.linkRecipient(tx, deviceId, found.id, update)
          : await lockChatOf(tx, deviceId, found.id);
        const row = chatId
          ? await tx.message.findUnique({ where: { id: found.id } })
          : null;
        if (!chatId || !row) return false;

        const from = row.status ?? "PENDING";
        const isNew = canMove(from, to);
        const rank = RANK[to];
        if (isNew) {
          await tx.whatsapp_official_outbox.updateMany({
            where: { id: row.id },
            data: { status: to, lease_until: null },
          });
        }
        await tx.message.update({
          where: { id: row.id },
          data: {
            wa_message_id: row.wa_message_id ?? update.waMessageId,
            // A read one was delivered, even if Meta does not say so.
            ...(rank >= RANK.DELIVERY_ACK && {
              delivered_at: row.delivered_at ?? occurredAt,
            }),
            ...(rank >= RANK.READ && { read_at: row.read_at ?? occurredAt }),
            ...(rank >= RANK.PLAYED && {
              played_at: row.played_at ?? occurredAt,
            }),
            ...(update.pricing && {
              pricing_category: update.pricing.category,
              pricing_type: update.pricing.type,
            }),
            ...(isNew && {
              status: to,
              failed_at: to === "FAILED" ? occurredAt : null,
              error_code: error?.code ?? null,
              error_reason: error?.reason ?? null,
              error_details: error?.details ?? null,
            }),
          },
        });
        if (!isNew) return true;
        if (error?.reason === "window_closed") {
          await closeWindow(tx, chatId, occurredAt);
        }
        await appendDeviceEvent(tx, deviceId, "message.status", {
          outboxId: row.id,
          status: to,
          ...(error && { reason: error.reason, error: toErrorDTO(error) }),
          ...carrierStatus(row.content_type),
        });
        return true;
      });
    } catch (cause) {
      throw mapPrismaError(cause);
    }
  }

  async changeIdentity(
    deviceId: string,
    { previousBsuid, current }: IdentityChange,
  ): Promise<boolean> {
    try {
      return await prisma.$transaction(async (tx) => {
        const known = await tx.chat.findFirst({
          where: { device_id: deviceId, bsuid: previousBsuid },
          select: { account_id: true },
        });
        if (!known) {
          // Already applied, or else the notice of the change before this one
          // may still be on its way.
          const applied = await tx.chat.count({
            where: { device_id: deviceId, bsuid: current.bsuid ?? "" },
          });
          return applied > 0;
        }
        await resolveChat(
          tx,
          { accountId: known.account_id, deviceId },
          current,
          { previousBsuid },
        );
        return true;
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findLastUnread(
    deviceId: string,
    chatId: string,
  ): Promise<{ waMessageId: string; occurredAt: Date } | null> {
    try {
      const row = await prisma.message.findFirst({
        where: {
          chat_id: chatId,
          device_id: deviceId,
          type: "INBOUND",
          read_at: null,
        },
        orderBy: [{ occurred_at: "desc" }, { id: "desc" }],
        select: { wa_message_id: true, occurred_at: true },
      });
      return row?.wa_message_id
        ? { waMessageId: row.wa_message_id, occurredAt: row.occurred_at }
        : null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async markRead(
    deviceId: string,
    chatId: string,
    until: Date,
    now: Date,
  ): Promise<number> {
    try {
      return await prisma.$transaction(async (tx) => {
        // The trigger changes the chat for each message: first the chat.
        await tx.$executeRaw`SELECT 1 FROM chat
          WHERE id = ${chatId} AND device_id = ${deviceId} FOR UPDATE`;
        const { count } = await tx.message.updateMany({
          where: {
            device_id: deviceId,
            chat_id: chatId,
            type: "INBOUND",
            read_at: null,
            occurred_at: { lte: until },
          },
          data: { read_at: now },
        });
        return count;
      });
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  async findRaw(deviceId: string, messageId: string): Promise<unknown> {
    try {
      const row = await prisma.message.findFirst({
        where: {
          id: messageId,
          device_id: deviceId,
          chat: { type: "WHATSAPP_OFFICIAL" },
        },
        select: { raw: true },
      });
      return row?.raw ? parseJson(row.raw) : null;
    } catch (error) {
      throw mapPrismaError(error);
    }
  }

  /** By Meta's id. A status can come before we saved that id, and then only our
   *  reference, which Meta returns, finds the message. */
  private async findSent(
    tx: Prisma.TransactionClient,
    deviceId: string,
    { waMessageId, reference }: StatusUpdate,
  ): Promise<{ id: string } | null> {
    const ours = {
      device_id: deviceId,
      type: "OUTBOUND",
      chat: { type: "WHATSAPP_OFFICIAL" },
    } as const;
    const select = { id: true };
    return (
      (await tx.message.findFirst({
        where: { ...ours, wa_message_id: waMessageId },
        select,
      })) ??
      (reference === null
        ? null
        : await tx.message.findFirst({
            where: { ...ours, id: reference, wa_message_id: null },
            select,
          }))
    );
  }

  private async linkRecipient(
    tx: Prisma.TransactionClient,
    deviceId: string,
    messageId: string,
    { to }: StatusUpdate,
  ): Promise<string | null> {
    const message = await tx.message.findUnique({
      where: { id: messageId },
      select: { account_id: true, chat: true },
    });
    if (!message || !to) return null;
    const { chat, account_id: accountId } = message;
    const isLinked =
      (to.bsuid === null || chat.bsuid === to.bsuid) &&
      (to.phone === null || chat.phone === to.phone);
    // With another BSUID, or with nothing but a phone to compare, this is not
    // enough to change who the chat belongs to.
    const canLink = chat.bsuid === null || chat.bsuid === to.bsuid;
    if (!isLinked && canLink) {
      await resolveChat(tx, { accountId, deviceId }, to, {
        knownChatId: chat.id,
      });
    }
    return lockChatOf(tx, deviceId, messageId);
  }
}
