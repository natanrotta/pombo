import { makeSync } from "@modules/whatsapp-official/test/official.factory";
import { summarizeSyncs } from "./template-sync-summary";

const done = (startedAt: string, savedTemplates: number) =>
  makeSync({
    status: "DONE",
    startedAt,
    finishedAt: startedAt,
    savedTemplates,
  });

describe("summarizeSyncs", () => {
  it("is null without any import", () => {
    expect(summarizeSyncs([])).toBeNull();
  });

  it("is the only one, when there is one", () => {
    const sync = done("2026-01-01T10:00:00.000Z", 3);
    expect(summarizeSyncs([sync])).toEqual(sync);
  });

  it("is as old as the oldest, with what they all saved", () => {
    const older = done("2026-01-01T10:00:00.000Z", 3);
    const newer = done("2026-01-02T10:00:00.000Z", 4);
    expect(summarizeSyncs([newer, older])).toEqual({
      ...older,
      savedTemplates: 7,
    });
  });

  it("runs while any runs", () => {
    const running = makeSync({ startedAt: "2026-01-01T09:00:00.000Z" });
    const failed = makeSync({
      status: "FAILED",
      errorReason: "TOKEN_INVALID",
      startedAt: "2026-01-01T11:00:00.000Z",
    });
    expect(summarizeSyncs([failed, running])?.status).toBe("RUNNING");
  });

  it("fails when any failed, with its reason", () => {
    const failed = makeSync({
      status: "FAILED",
      errorReason: "TOKEN_INVALID",
      startedAt: "2026-01-01T09:00:00.000Z",
      finishedAt: "2026-01-01T09:01:00.000Z",
    });
    const summary = summarizeSyncs([
      done("2026-01-02T10:00:00.000Z", 2),
      failed,
    ]);
    expect(summary).toMatchObject({
      status: "FAILED",
      errorReason: "TOKEN_INVALID",
      savedTemplates: 2,
    });
  });

  it("was never done while a WABA has none, unless another runs or failed", () => {
    const older = done("2026-01-01T10:00:00.000Z", 3);
    expect(summarizeSyncs([older], 2)).toBeNull();
    expect(summarizeSyncs([older], 1)).toEqual(older);
    const running = makeSync({ startedAt: "2026-01-02T09:00:00.000Z" });
    expect(summarizeSyncs([older, running], 3)?.status).toBe("RUNNING");
    const failed = makeSync({
      status: "FAILED",
      errorReason: "rate_limited",
      startedAt: "2026-01-02T09:00:00.000Z",
    });
    expect(summarizeSyncs([older, failed], 3)?.status).toBe("FAILED");
  });
});
