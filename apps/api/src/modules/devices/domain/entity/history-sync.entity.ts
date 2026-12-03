import type { HistorySyncDTO } from "@pingo/shared-types";
import {
  type HistorySyncStatus,
  type HistorySyncTrigger,
  isActiveHistorySync,
} from "../value-object/history-sync";

export interface HistorySyncProps {
  id: string;
  /** The tenant that owns the device (BASELINE R1). */
  accountId: string;
  deviceId: string;
  deviceName: string;
  trigger: HistorySyncTrigger;
  status: HistorySyncStatus;
  /** Chats for a MANUAL one; 100 (percent) for a PAIRING one; 0 until known. */
  total: number;
  done: number;
  errorCode: string | null;
  createdAt: Date;
  updatedAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
}

/** An import of the WhatsApp Web history of a device. */
export class HistorySync {
  constructor(private readonly props: HistorySyncProps) {}

  get id(): string {
    return this.props.id;
  }

  get accountId(): string {
    return this.props.accountId;
  }

  get deviceId(): string {
    return this.props.deviceId;
  }

  get trigger(): HistorySyncTrigger {
    return this.props.trigger;
  }

  get status(): HistorySyncStatus {
    return this.props.status;
  }

  get total(): number {
    return this.props.total;
  }

  get done(): number {
    return this.props.done;
  }

  get updatedAt(): Date {
    return this.props.updatedAt;
  }

  /** QUEUED or RUNNING: the device has no room for another one. */
  get isActive(): boolean {
    return isActiveHistorySync(this.props.status);
  }

  toJSON(): HistorySyncDTO {
    const iso = (date: Date | null): string | null =>
      date ? date.toISOString() : null;
    return {
      id: this.id,
      deviceId: this.deviceId,
      deviceName: this.props.deviceName,
      trigger: this.trigger,
      status: this.status,
      total: this.total,
      done: this.done,
      errorCode: this.props.errorCode,
      createdAt: this.props.createdAt.toISOString(),
      startedAt: iso(this.props.startedAt),
      finishedAt: iso(this.props.finishedAt),
    };
  }
}
