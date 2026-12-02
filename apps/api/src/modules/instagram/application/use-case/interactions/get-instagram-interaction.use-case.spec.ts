import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { makeInteraction } from "@modules/instagram/test/instagram.factory";
import { mockInstagramInteractionsRepository } from "@modules/instagram/test/mock-instagram.repositories";
import { ErrorCodes } from "@shared/error/error-codes";
import { GetInstagramInteractionUseCase } from "./get-instagram-interaction.use-case";

describe("GetInstagramInteractionUseCase", () => {
  const devices = new InMemoryDevicesRepository();
  devices.seedInstagram({ id: "ig-1", accountId: "account-1" });

  it("reads one interaction of a device of the account", async () => {
    const interactions = mockInstagramInteractionsRepository();
    const interaction = makeInteraction({ deviceId: "ig-1" });
    interactions.find.mockResolvedValue(interaction);
    const out = await new GetInstagramInteractionUseCase(
      devices,
      interactions,
    ).execute("account-1", "ig-1", interaction.id);
    expect(out.id).toBe(interaction.id);
    expect(interactions.find).toHaveBeenCalledWith("ig-1", interaction.id);
  });

  it("nothing of another account", async () => {
    const interactions = mockInstagramInteractionsRepository();
    await expect(
      new GetInstagramInteractionUseCase(devices, interactions).execute(
        "account-2",
        "ig-1",
        "i",
      ),
    ).rejects.toMatchObject({ code: ErrorCodes.NOT_FOUND });
    expect(interactions.find).not.toHaveBeenCalled();
  });
});
