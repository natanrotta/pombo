import type { QueueSummaryResponseDTO } from "@pingo/shared-types";
import {
  OutboxMessage,
  type OutboxMessageProps,
  REJECTED_REASON,
} from "@modules/messaging/domain/entity/outbox-message.entity";
import type {
  EnqueueData,
  EnqueueResult,
  IOutboxRepository,
} from "@modules/messaging/domain/repository/outbox-repository.interface";
import type { MessageStatus } from "@modules/messaging/domain/value-object/message-status";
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

  async summarize(accountId: string): Promise<QueueSummaryResponseDTO> {
    const count = (statuses: MessageStatus[]): number =>
      this.all().filter(
        (row) =>
          (row as Row).accountId === accountId && statuses.includes(row.status),
      ).length;
    return { pending: count(["PENDING", "SENDING"]), held: count(["HELD"]) };
  }

  async listForReview(
    accountId: string,
    limit: number,
  ): Promise<OutboxMessage[]> {
    return this.all()
      .filter(
        (row) =>
          (row as Row).accountId === accountId &&
          ["HELD", "UNCERTAIN", "FAILED"].includes(row.status) &&
          row.failureReason !== REJECTED_REASON,
      )
      .slice(0, limit)
      .map((row) => new OutboxMessage(row));
  }

  async transition(
    accountId: string,
    id: string,
    from: MessageStatus[],
    to: {
      status: MessageStatus;
      failureReason: string | null;
      requeueUntil?: Date;
    },
  ): Promise<boolean> {
    const row = this.rows.get(id);
    if (row?.accountId !== accountId || !from.includes(row.status)) {
      return false;
    }
    this.patch(id, {
      status: to.status,
      failureReason: to.failureReason,
      ...(to.requeueUntil ? { expiresAt: to.requeueUntil } : {}),
    });
    return true;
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
    const { firstContact, ...props } = data;
    const message = this.seed({
      ...props,
      isFirstContact: firstContact !== null,
      createdAt: new Date(),
    });
    return { kind: "created", message };
  }

  async purge(): Promise<number> {
    return 0;
  }
}
