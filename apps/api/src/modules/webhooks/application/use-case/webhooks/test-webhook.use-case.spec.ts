import type { DeviceWebhooks } from "@pingo/shared-types";
import { TestWebhookUseCase } from "./test-webhook.use-case";
import { InMemoryDevicesRepository } from "@modules/devices/test/in-memory-devices.repository";
import {
  receiveSecretContext,
  waitingSecretContext,
} from "@modules/devices/domain/entity/device.entity";
import { FakeWebhookSender } from "@modules/webhooks/test/fake-webhook-sender";
import { ErrorCodes } from "@shared/error/error-codes";
import { fakeContentCipher, mockLoggerProvider } from "@test/mocks";

const ACCOUNT = "account-a";
const URL = "https://hooks.example.com/pingo?token=abc";
const NO_HOOKS: DeviceWebhooks = {
  onConnect: null,
  onDisconnect: null,
  onReceive: null,
  onMessageStatus: null,
  onSend: null,
  onWaiting: null,
  onComment: null,
  onMention: null,
};

describe("TestWebhookUseCase", () => {
  let devices: InMemoryDevicesRepository;
  let sender: FakeWebhookSender;
  let logger: ReturnType<typeof mockLoggerProvider>;
  let sut: TestWebhookUseCase;
  const cipher = fakeContentCipher();

  beforeEach(() => {
    devices = new InMemoryDevicesRepository();
    sender = new FakeWebhookSender();
    logger = mockLoggerProvider();
    sut = new TestWebhookUseCase(devices, sender, cipher, logger);
  });

  const whatsapp = (webhooks: Partial<DeviceWebhooks> = {}) =>
    devices.seed({
      accountId: ACCOUNT,
      identifier: "5511988887777",
      webhooks: { ...NO_HOOKS, ...webhooks },
    });

  it("signs a sample of the hook's event and sends it to the saved URL", async () => {
    const device = whatsapp({ onConnect: URL });

    const result = await sut.execute(
      ACCOUNT,
      device.id,
      { hook: "onConnect" },
      "u",
    );

    expect(result).toEqual({
      delivered: true,
      statusCode: 200,
      error: null,
      latencyMs: expect.any(Number) as number,
    });
    expect(sender.sent).toHaveLength(1);
    const [request] = sender.sent;
    expect(request).toMatchObject({
      url: URL,
      secret: device.webhookSecret,
      receiverSecret: null,
      event: {
        type: "device.connected",
        deviceId: device.id,
        seq: 0,
        test: true,
        // A made-up number, never the device's own.
        data: { identifier: "5511999999999" },
      },
    });
    expect(request!.event.eventId).toMatch(/^evt_test_/);
  });

  it.each([
    ["timeout", null],
    ["network_error", null],
    ["blocked_url", null],
    ["http_error", 503],
  ] as const)(
    "reports a failure (%s) instead of throwing",
    async (error, statusCode) => {
      const device = whatsapp({ onSend: URL });
      sender.result = { ok: false, retryable: true, error, statusCode };

      const result = await sut.execute(
        ACCOUNT,
        device.id,
        { hook: "onSend" },
        "u",
      );

      expect(result).toEqual({
        delivered: false,
        statusCode,
        error,
        latencyMs: null,
      });
    },
  );

  it("also signs with the receiver's secret of onReceive and onWaiting", async () => {
    const device = whatsapp({ onReceive: URL, onWaiting: URL });
    devices.patch(device.id, {
      sealedReceiveSecret: cipher.seal(
        receiveSecretContext(device.id),
        "whsec_r",
      ),
      sealedWaitingSecret: cipher.seal(
        waitingSecretContext(device.id),
        "whsec_w",
      ),
    });

    await sut.execute(ACCOUNT, device.id, { hook: "onReceive" }, "u");
    await sut.execute(ACCOUNT, device.id, { hook: "onWaiting" }, "u");

    expect(sender.sent.map((request) => request.receiverSecret)).toEqual([
      "whsec_r",
      "whsec_w",
    ]);
    expect(sender.sent.map((request) => request.event.type)).toEqual([
      "message.received",
      "chats.waiting",
    ]);
  });

  it("refuses a receiver's secret that does not open, without sending", async () => {
    const device = whatsapp({ onReceive: URL });
    devices.patch(device.id, { sealedReceiveSecret: "broken" });

    await expect(
      sut.execute(ACCOUNT, device.id, { hook: "onReceive" }, "u"),
    ).rejects.toMatchObject({ code: ErrorCodes.INTERNAL_ERROR });
    expect(sender.sent).toHaveLength(0);
  });

  it("refuses a hook with no saved URL (WEBHOOK_URL_MISSING)", async () => {
    const device = whatsapp();

    await expect(
      sut.execute(ACCOUNT, device.id, { hook: "onReceive" }, "u"),
    ).rejects.toMatchObject({ code: ErrorCodes.WEBHOOK_URL_MISSING });
    expect(sender.sent).toHaveLength(0);
  });

  it("refuses a hook the type never calls (WEBHOOK_NOT_AVAILABLE)", async () => {
    const official = devices.seedOfficial({
      accountId: ACCOUNT,
      webhooks: { ...NO_HOOKS, onConnect: URL },
    });

    await expect(
      sut.execute(ACCOUNT, official.id, { hook: "onConnect" }, "u"),
    ).rejects.toMatchObject({ code: ErrorCodes.WEBHOOK_NOT_AVAILABLE });
    expect(sender.sent).toHaveLength(0);
  });

  it("sends Instagram's own shape: no phone and no JID", async () => {
    const instagram = devices.seedInstagram({
      accountId: ACCOUNT,
      webhooks: { ...NO_HOOKS, onReceive: URL, onComment: URL },
    });

    await sut.execute(ACCOUNT, instagram.id, { hook: "onReceive" }, "u");
    await sut.execute(ACCOUNT, instagram.id, { hook: "onComment" }, "u");

    expect(sender.sent[0]!.event).toMatchObject({
      type: "message.received",
      data: { phone: null, chatJid: null },
    });
    expect(sender.sent[1]!.event).toMatchObject({
      type: "comment.received",
      data: { kind: "COMMENT" },
    });
  });

  it("never reaches another account's device (R3)", async () => {
    const device = whatsapp({ onConnect: URL });

    await expect(
      sut.execute("account-b", device.id, { hook: "onConnect" }, "u"),
    ).rejects.toMatchObject({ code: ErrorCodes.DEVICE_NOT_FOUND });
    expect(sender.sent).toHaveLength(0);
  });

  it("logs who tested what, never the URL", async () => {
    const device = whatsapp({ onConnect: URL });

    await sut.execute(ACCOUNT, device.id, { hook: "onConnect" }, "user-1");

    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: ACCOUNT,
        userId: "user-1",
        deviceId: device.id,
        hook: "onConnect",
        delivered: true,
      }),
      "webhook test sent",
    );
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain(
      "hooks.example",
    );
  });
});
