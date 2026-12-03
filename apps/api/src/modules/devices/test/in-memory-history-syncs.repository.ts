import { randomUUID } from "node:crypto";
import {
  HistorySync,
  type HistorySyncProps,
} from "@modules/devices/domain/entity/history-sync.entity";
import type {
  HistoryChat,
  HistorySyncEnd,
  IHistorySyncsRepository,
} from "@modules/devices/domain/repository/history-syncs-repository.interface";
import {
  type HistorySyncWork,
  isActiveHistorySync,
} from "@modules/devices/domain/value-object/history-sync";
import type {
  QueueFailure,
  WorkState,
} from "@shared/provider/queue-provider.interface";

export function makeHistorySync(
  overrides: Partial<HistorySyncProps> = {},
): HistorySync {
  const now = new Date();
  return new HistorySync({
    id: randomUUID(),
    accountId: "account-1",
    deviceId: "device-1",
    deviceName: "Phone",
    trigger: "MANUAL",
    status: "QUEUED",
    total: 0,
    done: 0,
    errorCode: null,
    createdAt: now,
    updatedAt: now,
    startedAt: null,
    finishedAt: null,
    ...overrides,
  });
}

const propsOf = (sync: HistorySync): HistorySyncProps =>
  (sync as unknown as { props: HistorySyncProps }).props;

/** Mirrors the Prisma repository, the active-per-device index included. */
export class InMemoryHistorySyncsRepository implements IHistorySyncsRepository {
  readonly rows = new Map<string, HistorySyncProps>();
  /** By device id. */
  readonly chats = new Map<string, HistoryChat[]>();
  readonly failures: QueueFailure<HistorySyncWork>[] = [];
  /** Run inside `progressInternal`, to play a cancel between two chats. */
  onProgress: (id: string) => void = () => {};

  seed(overrides: Partial<HistorySyncProps> = {}): HistorySync {
    const sync = makeHistorySync(overrides);
    this.rows.set(sync.id, { ...propsOf(sync) });
    return sync;
  }

  get(id: string): HistorySyncProps | undefined {
    return this.rows.get(id);
  }

  private entity(props: HistorySyncProps | undefined): HistorySync | null {
    return props ? new HistorySync({ ...props }) : null;
  }

  private update(id: string, changes: Partial<HistorySyncProps>): void {
    const row = this.rows.get(id)!;
    this.rows.set(id, { ...row, ...changes, updatedAt: new Date() });
  }

  private activeOf(deviceId: string): HistorySyncProps | undefined {
    return [...this.rows.values()].find(
      (row) => row.deviceId === deviceId && isActiveHistorySync(row.status),
    );
  }

  async findActive(
    accountId: string,
    deviceId: string,
  ): Promise<HistorySync | null> {
    const row = this.activeOf(deviceId);
    return this.entity(row?.accountId === accountId ? row : undefined);
  }

  async createManual(
    accountId: string,
    deviceId: string,
  ): Promise<HistorySync | null> {
    if (this.activeOf(deviceId)) return null;
    return this.seed({ accountId, deviceId, trigger: "MANUAL" });
  }

  async list(
    accountId: string,
    filter: { active: boolean },
  ): Promise<HistorySync[]> {
    return [...this.rows.values()]
      .filter(
        (row) =>
          row.accountId === accountId &&
          (!filter.active || isActiveHistorySync(row.status)),
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((row) => new HistorySync({ ...row }));
  }

  async findById(accountId: string, id: string): Promise<HistorySync | null> {
    const row = this.rows.get(id);
    return this.entity(row?.accountId === accountId ? row : undefined);
  }

  async cancel(
    accountId: string,
    id: string,
    now: Date,
  ): Promise<HistorySync | null> {
    const row = this.rows.get(id);
    if (!row || row.accountId !== accountId) return null;
    if (isActiveHistorySync(row.status)) {
      this.update(id, { status: "CANCELED", finishedAt: now });
    }
    return this.entity(this.rows.get(id));
  }

  async closeIdlePairing(
    accountId: string,
    deviceId: string,
    idleSince: Date,
    now: Date,
  ): Promise<boolean> {
    const row = this.activeOf(deviceId);
    if (
      !row ||
      row.accountId !== accountId ||
      row.trigger !== "PAIRING" ||
      row.updatedAt >= idleSince
    ) {
      return false;
    }
    this.update(row.id, { status: "DONE", finishedAt: now });
    return true;
  }

  async findInternal(id: string): Promise<HistorySync | null> {
    return this.entity(this.rows.get(id));
  }

  async startInternal(id: string, now: Date): Promise<boolean> {
    const row = this.rows.get(id);
    if (!row || !isActiveHistorySync(row.status)) return false;
    this.update(id, { status: "RUNNING", startedAt: now });
    return true;
  }

  async progressInternal(
    id: string,
    progress: { done: number; total: number },
  ): Promise<boolean> {
    this.onProgress(id);
    if (this.rows.get(id)?.status !== "RUNNING") return false;
    this.update(id, progress);
    return true;
  }

  async finishInternal(
    id: string,
    end: HistorySyncEnd,
    errorCode: string | null,
    now: Date,
  ): Promise<boolean> {
    const row = this.rows.get(id);
    if (!row || !isActiveHistorySync(row.status)) return false;
    this.update(id, { status: end, errorCode, finishedAt: now });
    return true;
  }

  async listChatsInternal(deviceId: string): Promise<HistoryChat[]> {
    return this.chats.get(deviceId) ?? [];
  }

  async claimPendingInternal(): Promise<{ syncId: string; since: Date }[]> {
    return [...this.rows.values()]
      .filter(
        (row) => row.trigger === "MANUAL" && isActiveHistorySync(row.status),
      )
      .map((row) => ({ syncId: row.id, since: row.createdAt }));
  }

  async failInternal(failure: QueueFailure<HistorySyncWork>): Promise<void> {
    this.failures.push(failure);
  }

  async reopenInternal(id: string): Promise<boolean> {
    const row = this.rows.get(id);
    return !!row && isActiveHistorySync(row.status);
  }

  async stateInternal(id: string): Promise<WorkState> {
    const row = this.rows.get(id);
    if (!row) return "gone";
    if (isActiveHistorySync(row.status)) return "pending";
    return row.status === "FAILED" ? "failed" : "done";
  }
}
