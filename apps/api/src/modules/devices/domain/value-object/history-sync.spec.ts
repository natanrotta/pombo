import {
  HISTORY_SYNC_STATUSES,
  HISTORY_SYNC_TRIGGERS,
  type HistorySyncStatus,
  type HistorySyncTrigger,
} from "@pingo/shared-types";
import {
  history_sync_status,
  history_sync_trigger,
} from "@generated/prisma/enums";
import { HISTORY_SYNC_QUEUE, isActiveHistorySync } from "./history-sync";

describe("history sync vocabulary", () => {
  it("matches the Prisma enums", () => {
    expect([...HISTORY_SYNC_STATUSES].sort()).toEqual(
      Object.values(history_sync_status).sort(),
    );
    expect([...HISTORY_SYNC_TRIGGERS].sort()).toEqual(
      Object.values(history_sync_trigger).sort(),
    );
    expectTypeOf<HistorySyncStatus>().toEqualTypeOf<history_sync_status>();
    expectTypeOf<HistorySyncTrigger>().toEqualTypeOf<history_sync_trigger>();
  });

  it("counts only QUEUED and RUNNING as active", () => {
    expect(HISTORY_SYNC_STATUSES.filter(isActiveHistorySync)).toEqual([
      "QUEUED",
      "RUNNING",
    ]);
  });

  it("keys a job by its sync, and refuses a job without one", () => {
    expect(HISTORY_SYNC_QUEUE.key({ syncId: "s-1" })).toBe("s-1");
    expect(HISTORY_SYNC_QUEUE.schema.safeParse({}).success).toBe(false);
  });
});
