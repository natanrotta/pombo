import {
  OutboxMessage,
  type OutboxMessageProps,
} from "@modules/messaging/domain/entity/outbox-message.entity";
import type {
  EnqueueData,
  EnqueueResult,
  IOutboxRepository,
  QueuedSend,
} from "@modules/messaging/domain/repository/outbox-repository.interface";
import { makeOutboxMessage } from "./outbox-message.factory";

type Row = OutboxMessageProps & { accountId: string };

/**
 * In-memory send queue for specs. A row's account comes from `accountOf`, as it
 * comes from the device in the database. `patch` plays the connector.
 */
export class InMemoryOutboxRepository implements IOutboxRepository {
  private readonly rows = new Map<string, Row>();
  /** device id → account id */
  readonly accountOf = new Map<string, string>();

  seed(overrides: Partial<OutboxMessageProps> = {}): OutboxMessage {
    const message = makeOutboxMessage(overrides);
    const props = {
      ...(message as unknown as { props: OutboxMessageProps }).props,
    };
    this.rows.set(props.id, {
      ...props,
      accountId: this.accountOf.get(props.deviceId) ?? "",
    });
    return message;
  }

  patch(id: string, changes: Partial<OutboxMessageProps>): void {
    this.rows.set(id, { ...this.rows.get(id)!, ...changes });
  }

  all(): OutboxMessageProps[] {
    return [...this.rows.values()];
  }

  async findById(accountId: string, id: string): Promise<OutboxMessage | null> {
    const row = this.rows.get(id);
    return row?.accountId === accountId ? new OutboxMessage(row) : null;
  }

  /** What each send carried besides its row, by its id. */
  readonly extras = new Map<
    string,
    Pick<QueuedSend, "stored" | "replyToMessageId" | "mediaUploadId">
  >();

  async findQueued(
    accountId: string,
    deviceId: string,
    id: string,
  ): Promise<QueuedSend | null> {
    const row = this.rows.get(id);
    if (row?.accountId !== accountId || row.deviceId !== deviceId) return null;
    return {
      message: new OutboxMessage(row),
      stored: { type: "text", content: {} },
      replyToMessageId: null,
      mediaUploadId: null,
      ...this.extras.get(id),
    };
  }

  async findByIdempotencyKey(
    deviceId: string,
    idempotencyKey: string,
  ): Promise<OutboxMessage | null> {
    const row = this.all().find(
      (candidate) =>
        candidate.deviceId === deviceId &&
        candidate.idempotencyKey === idempotencyKey,
    );
    return row ? new OutboxMessage(row) : null;
  }

  async enqueue(data: EnqueueData): Promise<EnqueueResult> {
    const existing = await this.findByIdempotencyKey(
      data.deviceId,
      data.idempotencyKey,
    );
    if (existing) return { kind: "existing", message: existing };

    if (data.firstContact) {
      const people = new Set(
        this.all()
          .filter((row) => row.deviceId === data.deviceId && row.isFirstContact)
          .map((row) => row.toJid),
      );
      if (!people.has(data.toJid) && people.size >= data.firstContact.limit) {
        return { kind: "first-contact-limit" };
      }
    }
    const {
      firstContact,
      stored,
      replyToMessageId = null,
      mediaUploadId = null,
      // The phone only opens the chat (Prisma's repository); a row has none.
      phone: _phone,
      ...props
    } = data;
    const message = this.seed({
      ...props,
      // One chat for each recipient, as in the database.
      chatId: `chat-${data.toJid}`,
      isFirstContact: firstContact !== null,
      createdAt: new Date(),
    });
    this.extras.set(message.id, { stored, replyToMessageId, mediaUploadId });
    return { kind: "created", message };
  }

  /** The chats `openChat` opened, by their JID. */
  readonly opened: { deviceId: string; jid: string; phone: string | null }[] =
    [];

  async openChat({
    deviceId,
    jid,
    phone,
  }: {
    deviceId: string;
    jid: string;
    phone: string | null;
  }): Promise<string | null> {
    if (!this.accountOf.has(deviceId)) return null;
    this.opened.push({ deviceId, jid, phone });
    return `chat-${jid}`;
  }
}
