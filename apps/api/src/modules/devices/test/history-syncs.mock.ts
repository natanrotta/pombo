import { randomUUID } from "node:crypto";
import {
  HistorySync,
  type HistorySyncProps,
} from "@modules/devices/domain/entity/history-sync.entity";
import type { IHistorySyncsRepository } from "@modules/devices/domain/repository/history-syncs-repository.interface";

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

export const mockHistorySyncsRepository = () => ({
  listPairing: vi
    .fn<IHistorySyncsRepository["listPairing"]>()
    .mockResolvedValue([]),
  stopPairing: vi
    .fn<IHistorySyncsRepository["stopPairing"]>()
    .mockResolvedValue(null),
  listChatsInternal: vi
    .fn<IHistorySyncsRepository["listChatsInternal"]>()
    .mockResolvedValue([]),
  notifyInternal: vi
    .fn<IHistorySyncsRepository["notifyInternal"]>()
    .mockResolvedValue(undefined),
});
