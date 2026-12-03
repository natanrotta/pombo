import { describe, expect, it } from "vitest";
import type { TemplateSync } from "@/modules/templates/domain/entities/Template";
import {
  isSyncStalled,
  SYNC_POLL_LIMIT_MS,
  SYNC_POLL_MS,
  syncPollInterval,
} from "./syncPolling";

const STARTED = Date.parse("2026-01-01T12:00:00.000Z");

const sync = (status: TemplateSync["status"]): TemplateSync => ({
  status,
  savedTemplates: 0,
  errorReason: null,
  startedAt: new Date(STARTED).toISOString(),
  finishedAt: null,
});

describe("syncPolling", () => {
  it("follows a running import", () => {
    expect(syncPollInterval(sync("RUNNING"), STARTED + 1_000)).toBe(
      SYNC_POLL_MS,
    );
    expect(isSyncStalled(sync("RUNNING"), STARTED + 1_000)).toBe(false);
  });

  it("stops after about 5 minutes, and says it stalled", () => {
    const later = STARTED + SYNC_POLL_LIMIT_MS + 1;
    expect(syncPollInterval(sync("RUNNING"), later)).toBe(false);
    expect(isSyncStalled(sync("RUNNING"), later)).toBe(true);
  });

  it("does not follow one that ended, or none", () => {
    const later = STARTED + SYNC_POLL_LIMIT_MS + 1;
    expect(syncPollInterval(sync("DONE"), STARTED)).toBe(false);
    expect(syncPollInterval(null, STARTED)).toBe(false);
    expect(isSyncStalled(sync("FAILED"), later)).toBe(false);
  });
});
