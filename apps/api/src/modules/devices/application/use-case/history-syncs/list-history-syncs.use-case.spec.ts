import { InMemoryHistorySyncsRepository } from "@modules/devices/test/in-memory-history-syncs.repository";
import { ListHistorySyncsUseCase } from "./list-history-syncs.use-case";
import { PAIRING_IDLE_MS } from "./pairing-idle";

describe("ListHistorySyncsUseCase", () => {
  const setup = () => {
    const syncs = new InMemoryHistorySyncsRepository();
    return { syncs, sut: new ListHistorySyncsUseCase(syncs) };
  };

  it("lists only the account's imports", async () => {
    const { syncs, sut } = setup();
    const mine = syncs.seed({ accountId: "acc-1" });
    syncs.seed({ accountId: "acc-2", deviceId: "device-2" });
    const out = await sut.execute("acc-1", { active: false });
    expect(out.map((sync) => sync.id)).toEqual([mine.id]);
    expect(out[0]).toMatchObject({ deviceName: "Phone", status: "QUEUED" });
  });

  it("active: only QUEUED and RUNNING, without an idle pairing import", async () => {
    const { syncs, sut } = setup();
    const running = syncs.seed({ accountId: "acc-1", status: "RUNNING" });
    syncs.seed({ accountId: "acc-1", deviceId: "d-2", status: "DONE" });
    syncs.seed({
      accountId: "acc-1",
      deviceId: "d-3",
      trigger: "PAIRING",
      status: "RUNNING",
      updatedAt: new Date(Date.now() - PAIRING_IDLE_MS - 1000),
    });
    const out = await sut.execute("acc-1", { active: true });
    expect(out.map((sync) => sync.id)).toEqual([running.id]);
    expect(await sut.execute("acc-1", { active: false })).toHaveLength(3);
  });
});
