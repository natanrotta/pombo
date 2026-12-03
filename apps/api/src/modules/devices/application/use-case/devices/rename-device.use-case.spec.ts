import { RenameDeviceUseCase } from "./rename-device.use-case";
import { RegisterDeviceUseCase } from "./register-device.use-case";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { NotFoundError } from "@shared/error";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockLoggerProvider } from "@test/mocks";

const ACCOUNT_A = "account-a";
const ACCOUNT_B = "account-b";

const setup = async () => {
  const devices = new InMemoryDevicesRepository();
  const logger = mockLoggerProvider();
  const { id } = await new RegisterDeviceUseCase(devices).execute(ACCOUNT_A, {
    name: "phone",
  });
  return { devices, id, logger, sut: new RenameDeviceUseCase(devices, logger) };
};

describe("RenameDeviceUseCase", () => {
  it("renames an unofficial device and returns its projection", async () => {
    const { devices, id, sut } = await setup();

    const result = await sut.execute(ACCOUNT_A, id, { name: "Loja" }, "u");

    expect(result).toMatchObject({ id, name: "Loja", type: "WHATSAPP" });
    expect(result).not.toHaveProperty("webhookSecret");
    expect((await devices.findAny(ACCOUNT_A, id))?.name).toBe("Loja");
  });

  it("renames an official device and an Instagram account", async () => {
    const { devices, sut } = await setup();
    const official = devices.seedOfficial({ accountId: ACCOUNT_A });
    const instagram = devices.seedInstagram({ accountId: ACCOUNT_A });

    await expect(
      sut.execute(ACCOUNT_A, official.id, { name: "Oficial" }, "u"),
    ).resolves.toMatchObject({ name: "Oficial", type: "WHATSAPP_OFFICIAL" });
    await expect(
      sut.execute(ACCOUNT_A, instagram.id, { name: "Insta" }, "u"),
    ).resolves.toMatchObject({ name: "Insta", type: "INSTAGRAM" });
  });

  it("keeps the same name without a conflict", async () => {
    const { id, sut } = await setup();

    await expect(
      sut.execute(ACCOUNT_A, id, { name: "phone" }, "u"),
    ).resolves.toMatchObject({ name: "phone" });
  });

  it("refuses the name of another device of the account", async () => {
    const { devices, id, sut } = await setup();
    await new RegisterDeviceUseCase(devices).execute(ACCOUNT_A, {
      name: "other",
    });

    await expect(
      sut.execute(ACCOUNT_A, id, { name: "other" }, "u"),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NAME_TAKEN });
  });

  it("throws DEVICE_NOT_FOUND for another account's device (R3)", async () => {
    const { devices, id, sut } = await setup();

    const attempt = sut.execute(ACCOUNT_B, id, { name: "x" }, "u");

    await expect(attempt).rejects.toBeInstanceOf(NotFoundError);
    await expect(attempt).rejects.toMatchObject({
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    expect((await devices.findAny(ACCOUNT_A, id))?.name).toBe("phone");
  });

  it("logs who renamed which device, without the name", async () => {
    const { id, sut, logger } = await setup();

    await sut.execute(ACCOUNT_A, id, { name: "Loja" }, "user-1");

    expect(logger.info).toHaveBeenCalledWith(
      { accountId: ACCOUNT_A, userId: "user-1", deviceId: id },
      "device renamed",
    );
  });
});
