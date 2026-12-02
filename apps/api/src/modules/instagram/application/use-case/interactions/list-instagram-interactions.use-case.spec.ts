import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { makeInteraction } from "@modules/instagram/test/instagram.factory";
import { mockInstagramInteractionsRepository } from "@modules/instagram/test/mock-instagram.repositories";
import { ErrorCodes } from "@shared/error/error-codes";
import { ListInstagramInteractionsUseCase } from "./list-instagram-interactions.use-case";

function setup() {
  const devices = new InMemoryDevicesRepository();
  devices.seedInstagram({ id: "ig-1", accountId: "account-1" });
  devices.seedInstagram({ id: "ig-2", accountId: "account-1" });
  devices.seedInstagram({ id: "ig-3", accountId: "account-2" });
  devices.seedOfficial({ id: "official-1", accountId: "account-1" });
  const interactions = mockInstagramInteractionsRepository();
  const sut = new ListInstagramInteractionsUseCase(devices, interactions);
  return { interactions, sut };
}

describe("ListInstagramInteractionsUseCase", () => {
  it("lists every Instagram device of the account, and no other", async () => {
    const { sut, interactions } = setup();
    await sut.execute("account-1", { limit: 10 });
    expect(interactions.list).toHaveBeenCalledWith(["ig-1", "ig-2"], {
      kind: undefined,
      before: undefined,
      limit: 11,
    });
  });

  it("only the devices a token reaches", async () => {
    const { sut, interactions } = setup();
    await sut.execute("account-1", { limit: 10 }, (id) => id === "ig-2");
    expect(interactions.list).toHaveBeenCalledWith(["ig-2"], expect.anything());
  });

  it("pages by the last one shown", async () => {
    const { sut, interactions } = setup();
    const page = [1, 2, 3].map((minutes) =>
      makeInteraction({
        occurredAt: new Date(Date.UTC(2026, 11, 1, 0, minutes)),
      }),
    );
    interactions.list.mockResolvedValue(page);
    const out = await sut.execute("account-1", {
      deviceId: "ig-1",
      kind: "COMMENT",
      limit: 2,
    });
    expect(out.interactions).toHaveLength(2);
    expect(out.nextBefore).toBe(
      `${page[1]!.occurredAt.getTime()}_${page[1]!.id}`,
    );
    await sut.execute("account-1", {
      deviceId: "ig-1",
      before: out.nextBefore!,
      limit: 2,
    });
    expect(interactions.list).toHaveBeenLastCalledWith(["ig-1"], {
      kind: undefined,
      before: { occurredAt: page[1]!.occurredAt, id: page[1]!.id },
      limit: 3,
    });
  });

  it("another account's device does not exist, and a WhatsApp one is refused", async () => {
    const { sut } = setup();
    await expect(
      sut.execute("account-1", { deviceId: "ig-3", limit: 10 }),
    ).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    await expect(
      sut.execute("account-1", { deviceId: "official-1", limit: 10 }),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_TYPE_MISMATCH });
    await expect(
      sut.execute("account-1", { deviceId: "ig-1", limit: 10 }, () => false),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
  });

  it("refuses a position it did not give", async () => {
    await expect(
      setup().sut.execute("account-1", { before: "nonsense", limit: 10 }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});
