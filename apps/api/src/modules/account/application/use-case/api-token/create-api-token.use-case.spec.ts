import { CreateApiTokenUseCase } from "./create-api-token.use-case";
import { hashApiToken } from "@modules/account/application/service/api-token.generator";
import { InMemoryApiTokenRepository } from "@modules/account/test/in-memory-api-token.repository";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import { mockLoggerProvider } from "@test/mocks";

describe("CreateApiTokenUseCase", () => {
  const tokens = new InMemoryApiTokenRepository();
  const devices = new InMemoryDevicesRepository();
  const logger = mockLoggerProvider();
  const sut = new CreateApiTokenUseCase(tokens, devices, logger);
  const mine = devices.seed({ accountId: "a" });
  const theirs = devices.seed({ accountId: "b" });
  const create = (name: string, deviceId = mine.id) =>
    sut.execute({
      accountId: "a",
      userId: "u",
      name,
      scopes: ["read", "send"],
      deviceIds: [deviceId],
      recipientRule: "known",
      allowedRecipients: [],
      allowMediaUrls: true,
    });

  it("returns the clear token once and stores only its hash", async () => {
    const { token, apiToken } = await create("Agente");

    expect(token).toMatch(/^pgo_[0-9a-f]{40}$/);
    expect(JSON.stringify(apiToken)).not.toContain(token);
    expect(apiToken).toMatchObject({
      name: "Agente",
      scopes: ["read", "send"],
      deviceIds: [mine.id],
      recipientRule: "known",
      allowMediaUrls: true,
    });
    const stored = await tokens.findActiveByHash(hashApiToken(token));
    expect(stored?.id).toBe(apiToken.id);
    expect(stored?.access.recipientRule).toBe("known");
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain(token);
  });

  it("does not revoke the other tokens", async () => {
    const before = (await tokens.list("a")).length;
    await create("Outro");
    expect(await tokens.list("a")).toHaveLength(before + 1);
  });

  it("refuses another account's device as not found, and creates nothing", async () => {
    const before = (await tokens.list("a")).length;
    await expect(create("Alheio", theirs.id)).rejects.toMatchObject({
      statusCode: 404,
      code: ErrorCodes.DEVICE_NOT_FOUND,
    });
    await expect(
      create("Inexistente", "00000000-0000-4000-8000-000000000000"),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
    expect(await tokens.list("a")).toHaveLength(before);
  });
});
