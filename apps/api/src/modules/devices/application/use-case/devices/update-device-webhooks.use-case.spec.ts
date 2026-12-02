import { UpdateDeviceWebhooksUseCase } from "./update-device-webhooks.use-case";
import { RegisterDeviceUseCase } from "./register-device.use-case";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import { ErrorCodes } from "@shared/error/error-codes";
import {
  receiveSecretContext,
  waitingSecretContext,
} from "@modules/devices/domain/entity/device.entity";
import { fakeContentCipher, mockLoggerProvider } from "@test/mocks";

const ACCOUNT_A = "account-a";
const ACCOUNT_B = "account-b";

const setup = async () => {
  const cipher = fakeContentCipher();
  const logger = mockLoggerProvider();
  const devices = new InMemoryDevicesRepository();
  const { id } = await new RegisterDeviceUseCase(devices).execute(ACCOUNT_A, {
    name: "phone",
  });
  const sut = new UpdateDeviceWebhooksUseCase(devices, cipher, logger);
  return { devices, id, sut, cipher, logger };
};

describe("UpdateDeviceWebhooksUseCase", () => {
  it("sets the provided URLs and leaves the rest untouched", async () => {
    const { id, sut } = await setup();

    const result = await sut.execute(
      ACCOUNT_A,
      id,
      {
        onConnect: "https://hook/connect",
        onSend: "https://hook/send",
      },
      "u",
    );

    expect(result.webhooks).toEqual({
      onConnect: "https://hook/connect",
      onDisconnect: null,
      onReceive: null,
      onMessageStatus: null,
      onSend: "https://hook/send",
      onAlert: null,
      onWaiting: null,
      onComment: null,
      onMention: null,
    });
    // Never exposes the secret.
    expect(result).not.toHaveProperty("webhookSecret");
  });

  it("clears a URL when null is passed and leaves absent keys unchanged", async () => {
    const { id, sut } = await setup();
    await sut.execute(
      ACCOUNT_A,
      id,
      {
        onConnect: "https://hook/connect",
        onDisconnect: "https://hook/disconnect",
      },
      "u",
    );

    const result = await sut.execute(ACCOUNT_A, id, { onConnect: null }, "u");

    expect(result.webhooks.onConnect).toBeNull();
    expect(result.webhooks.onDisconnect).toBe("https://hook/disconnect");
  });

  it("leaves the webhookSecret untouched (spec §9.1 — secret intocado)", async () => {
    const { devices, id, sut } = await setup();
    const before = (await devices.findByIdInternal(id))?.webhookSecret;
    expect(before).toBeTruthy();

    await sut.execute(ACCOUNT_A, id, { onConnect: "https://hook" }, "u");

    const after = (await devices.findByIdInternal(id))?.webhookSecret;
    expect(after).toBe(before);
  });

  it("stores, keeps and removes the receiver's secret, without returning it", async () => {
    const { devices, id, sut, cipher, logger } = await setup();
    const receiveSecret = "whsec_c2VjcmV0";
    const stored = async () => {
      const sealed = (await devices.findByIdInternal(id))?.sealedReceiveSecret;
      expect(sealed).not.toBe(receiveSecret);
      return sealed ? cipher.open(receiveSecretContext(id), sealed) : null;
    };

    const result = await sut.execute(
      ACCOUNT_A,
      id,
      {
        onReceiveSecret: receiveSecret,
      },
      "u",
    );
    expect(result.hasReceiveSecret).toBe(true);
    expect(JSON.stringify(result)).not.toContain(receiveSecret);

    await sut.execute(ACCOUNT_A, id, { onReceive: "https://hook/new" }, "u");
    expect(await stored()).toBe(receiveSecret);

    await sut.execute(ACCOUNT_A, id, { onReceiveSecret: null }, "u");
    expect(await stored()).toBeNull();
    expect(JSON.stringify(logger.info.mock.calls)).not.toMatch(/whsec_|https:/);
  });

  it("keeps the two receivers' secrets apart", async () => {
    const { devices, id, sut, cipher, logger } = await setup();
    const result = await sut.execute(
      ACCOUNT_A,
      id,
      {
        onReceiveSecret: "whsec_cmVjZWl2ZQ==",
        onWaitingSecret: "whsec_d2FpdA==",
      },
      "u",
    );
    expect(result).toMatchObject({
      hasReceiveSecret: true,
      hasWaitingSecret: true,
    });
    expect(JSON.stringify(result)).not.toContain("whsec_");

    const { sealedWaitingSecret } = (await devices.findByIdInternal(id))!;
    expect(cipher.open(waitingSecretContext(id), sealedWaitingSecret!)).toBe(
      "whsec_d2FpdA==",
    );
    expect(
      cipher.open(receiveSecretContext(id), sealedWaitingSecret!),
    ).toBeNull();

    await sut.execute(ACCOUNT_A, id, { onWaitingSecret: null }, "u");
    expect(await devices.findByIdInternal(id)).toMatchObject({
      sealedWaitingSecret: null,
      sealedReceiveSecret: expect.any(String) as string,
    });
    expect(logger.info.mock.calls[0]![0]).toMatchObject({
      changed: ["onReceiveSecret", "onWaitingSecret"],
    });
  });

  it("works on an official device", async () => {
    const { devices, sut, cipher } = await setup();
    const { id } = devices.seedOfficial({ accountId: ACCOUNT_A });
    const result = await sut.execute(
      ACCOUNT_A,
      id,
      { onReceive: "https://hook/r", onReceiveSecret: "whsec_c2VjcmV0" },
      "u",
    );
    expect(result).toMatchObject({
      type: "WHATSAPP_OFFICIAL",
      webhooks: { onReceive: "https://hook/r", onSend: null },
      hasReceiveSecret: true,
    });
    expect((await devices.findByIdInternal(id))!.sealedReceiveSecret).toBe(
      cipher.seal(receiveSecretContext(id), "whsec_c2VjcmV0"),
    );
  });

  it("changes only the limits that were sent", async () => {
    const { id, sut } = await setup();
    const result = await sut.execute(
      ACCOUNT_A,
      id,
      { waiting: { maxChats: 3 } },
      "u",
    );
    expect(result).toMatchObject({
      waiting: { maxChats: 3, maxWaitMinutes: 15, messagesPerChat: 15 },
    });
  });

  it("throws DEVICE_NOT_FOUND for a device owned by another account (R3)", async () => {
    const { id, sut } = await setup();

    await expect(
      sut.execute(ACCOUNT_B, id, { onConnect: "https://hook" }, "u"),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
  });
});
