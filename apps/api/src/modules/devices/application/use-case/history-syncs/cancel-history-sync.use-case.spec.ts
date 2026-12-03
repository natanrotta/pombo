import { InMemoryHistorySyncsRepository } from "@modules/devices/test/in-memory-history-syncs.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { CancelHistorySyncUseCase } from "./cancel-history-sync.use-case";

describe("CancelHistorySyncUseCase", () => {
  const setup = () => {
    const syncs = new InMemoryHistorySyncsRepository();
    return { syncs, sut: new CancelHistorySyncUseCase(syncs) };
  };

  it("cancels an active import", async () => {
    const { syncs, sut } = setup();
    const sync = syncs.seed({ accountId: "acc-1", status: "RUNNING" });
    const out = await sut.execute("acc-1", sync.id);
    expect(out.status).toBe("CANCELED");
    expect(out.finishedAt).not.toBeNull();
  });

  it("leaves one that already ended as it is", async () => {
    const { syncs, sut } = setup();
    const sync = syncs.seed({ accountId: "acc-1", status: "DONE" });
    expect((await sut.execute("acc-1", sync.id)).status).toBe("DONE");
  });

  it("does not find another account's import (R3)", async () => {
    const { syncs, sut } = setup();
    const sync = syncs.seed({ accountId: "acc-2", status: "RUNNING" });
    await expect(sut.execute("acc-1", sync.id)).rejects.toMatchObject({
      code: ErrorCodes.HISTORY_SYNC_NOT_FOUND,
    });
    expect(syncs.get(sync.id)?.status).toBe("RUNNING");
  });
});
