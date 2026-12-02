import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { makeInteraction } from "@modules/instagram/test/instagram.factory";
import { mockInstagramInteractionsRepository } from "@modules/instagram/test/mock-instagram.repositories";
import { ErrorCodes } from "@shared/error/error-codes";
import { GetInstagramInteractionsByIdsUseCase } from "./get-instagram-interactions-by-ids.use-case";

describe("GetInstagramInteractionsByIdsUseCase", () => {
  const devices = new InMemoryDevicesRepository();
  devices.seedInstagram({ id: "ig-1", accountId: "account-1" });

  it("reads the interactions of a device of the account, each id once", async () => {
    const interactions = mockInstagramInteractionsRepository();
    const interaction = makeInteraction({
      deviceId: "ig-1",
      messageId: "m-1",
      chatId: "c-1",
    });
    interactions.findMany.mockResolvedValue([interaction]);
    const out = await new GetInstagramInteractionsByIdsUseCase(
      devices,
      interactions,
    ).execute("account-1", "ig-1", [interaction.id, interaction.id]);
    expect(out).toEqual([
      expect.objectContaining({
        id: interaction.id,
        messageId: "m-1",
        chatId: "c-1",
        canReplyInPublic: true,
      }),
    ]);
    expect(interactions.findMany).toHaveBeenCalledWith("ig-1", [
      interaction.id,
    ]);
  });

  it("nothing of another account", async () => {
    const interactions = mockInstagramInteractionsRepository();
    await expect(
      new GetInstagramInteractionsByIdsUseCase(devices, interactions).execute(
        "account-2",
        "ig-1",
        ["i"],
      ),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
    expect(interactions.findMany).not.toHaveBeenCalled();
  });
});
