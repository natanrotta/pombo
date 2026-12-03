import { makeHistorySync } from "@modules/devices/test/in-memory-history-syncs.repository";

describe("HistorySync entity", () => {
  it("is active only while QUEUED or RUNNING", () => {
    expect(makeHistorySync({ status: "QUEUED" }).isActive).toBe(true);
    expect(makeHistorySync({ status: "RUNNING" }).isActive).toBe(true);
    for (const status of ["DONE", "FAILED", "CANCELED"] as const) {
      expect(makeHistorySync({ status }).isActive).toBe(false);
    }
  });

  it("projects the wire shape with ISO dates and without the account", () => {
    const sync = makeHistorySync({
      id: "s-1",
      deviceId: "d-1",
      deviceName: "Loja",
      status: "FAILED",
      total: 4,
      done: 2,
      errorCode: "HISTORY_SYNC_UNAVAILABLE",
      createdAt: new Date("2026-12-01T10:00:00.000Z"),
      startedAt: new Date("2026-12-01T10:00:01.000Z"),
      finishedAt: null,
    });
    expect(sync.toJSON()).toEqual({
      id: "s-1",
      deviceId: "d-1",
      deviceName: "Loja",
      trigger: "MANUAL",
      status: "FAILED",
      total: 4,
      done: 2,
      errorCode: "HISTORY_SYNC_UNAVAILABLE",
      createdAt: "2026-12-01T10:00:00.000Z",
      startedAt: "2026-12-01T10:00:01.000Z",
      finishedAt: null,
    });
  });
});
