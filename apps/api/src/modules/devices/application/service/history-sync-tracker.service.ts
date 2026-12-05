import { randomUUID } from "node:crypto";
import { inject, injectable } from "tsyringe";
import { DI_TOKENS } from "@core/container/tokens";
import {
  HistorySync,
  type HistorySyncProps,
} from "@modules/devices/domain/entity/history-sync.entity";
import type { IHistorySyncsRepository } from "@modules/devices/domain/repository/history-syncs-repository.interface";
import { isActiveHistorySync } from "@modules/devices/domain/value-object/history-sync";
import type { ILoggerProvider } from "@shared/provider/logger-provider.interface";

export type HistorySyncEnd = "DONE" | "FAILED" | "CANCELED";

/**
 * The "sync now" imports of this process, in memory: one per device at a
 * time, and the last one of each device after it ends. A restart loses them,
 * and what they imported stays; another process does not see them (a list or a
 * cancel reaches only the process that runs it). Every change is told to the
 * dashboards, in every process, through Postgres (`notifyInternal`).
 */
@injectable()
export class HistorySyncTracker {
  /** By device: the active one, or the last that ended. */
  private readonly syncs = new Map<string, HistorySyncProps>();

  constructor(
    @inject(DI_TOKENS.HistorySyncsRepository)
    private readonly historySyncs: IHistorySyncsRepository,
    @inject(DI_TOKENS.LoggerProvider)
    private readonly logger: ILoggerProvider,
  ) {}

  /** A new QUEUED one, unless the device has an active one: then that one. */
  start(
    device: { accountId: string; deviceId: string; deviceName: string },
    now: Date,
  ): { sync: HistorySync; isNew: boolean } {
    const current = this.syncs.get(device.deviceId);
    if (current && isActiveHistorySync(current.status)) {
      return { sync: new HistorySync({ ...current }), isNew: false };
    }
    const props: HistorySyncProps = {
      id: randomUUID(),
      ...device,
      trigger: "MANUAL",
      status: "QUEUED",
      total: 0,
      done: 0,
      errorCode: null,
      createdAt: now,
      updatedAt: now,
      startedAt: null,
      finishedAt: null,
    };
    this.syncs.set(device.deviceId, props);
    this.announce(props);
    return { sync: new HistorySync({ ...props }), isNew: true };
  }

  /** Newest first. `active`: only QUEUED and RUNNING. */
  list(accountId: string, filter: { active: boolean }): HistorySync[] {
    return [...this.syncs.values()]
      .filter(
        (props) =>
          props.accountId === accountId &&
          (!filter.active || isActiveHistorySync(props.status)),
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((props) => new HistorySync({ ...props }));
  }

  /** Ends an active one as CANCELED: the import sees it before the next chat.
   *  Returns it as it is now, or null when the account has no such import in
   *  this process. */
  cancel(accountId: string, id: string, now: Date): HistorySync | null {
    const props = this.find(id);
    if (!props || props.accountId !== accountId) return null;
    this.finish(id, "CANCELED", null, now);
    return new HistorySync({ ...props });
  }

  // ── The import that runs ────────────────────────────────────────────────
  /** The one with this id, while it is active. */
  findActive(id: string): HistorySync | null {
    const props = this.find(id);
    return props && isActiveHistorySync(props.status)
      ? new HistorySync({ ...props })
      : null;
  }

  /** QUEUED → RUNNING. False when it is no longer active (canceled). */
  begin(id: string, now: Date): boolean {
    return this.change(id, (props) => {
      props.status = "RUNNING";
      props.startedAt = now;
    });
  }

  /** Only while active: false once it was canceled. */
  progress(id: string, progress: { done: number; total: number }): boolean {
    return this.change(id, (props) => {
      props.done = progress.done;
      props.total = progress.total;
    });
  }

  /** Ends an active one. False when it had already ended. */
  finish(
    id: string,
    end: HistorySyncEnd,
    errorCode: string | null,
    now: Date,
  ): boolean {
    return this.change(id, (props) => {
      props.status = end;
      props.errorCode = errorCode;
      props.finishedAt = now;
    });
  }

  /** The process stops: every active one ends as FAILED, and their imports
   *  stop before the next chat. */
  stopAll(errorCode: string, now: Date): void {
    for (const props of [...this.syncs.values()]) {
      this.finish(props.id, "FAILED", errorCode, now);
    }
  }

  private find(id: string): HistorySyncProps | undefined {
    return [...this.syncs.values()].find((props) => props.id === id);
  }

  private change(
    id: string,
    apply: (props: HistorySyncProps) => void,
  ): boolean {
    const props = this.find(id);
    if (!props || !isActiveHistorySync(props.status)) return false;
    apply(props);
    props.updatedAt = new Date();
    this.announce(props);
    return true;
  }

  /** Never fails the import: the dashboard reads the list again later. */
  private announce(props: HistorySyncProps): void {
    const { id, status, done, total, errorCode } = props;
    void this.historySyncs
      .notifyInternal(props.accountId, props.deviceId, {
        id,
        status,
        done,
        total,
        errorCode,
      })
      .catch((error: unknown) => {
        this.logger.warn(
          {
            deviceId: props.deviceId,
            error: error instanceof Error ? error.name : "unknown",
          },
          "the progress of a history sync was not told",
        );
      });
  }
}
