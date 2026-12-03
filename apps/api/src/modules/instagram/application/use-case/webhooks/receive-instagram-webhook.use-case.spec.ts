import { createHash, createHmac } from "node:crypto";
import { mockQueueProvider } from "@test/mocks";
import { UnauthorizedError } from "@shared/error";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { INSTAGRAM_EVENT_QUEUE } from "@modules/instagram/domain/value-object/instagram-queues";
import { mockInstagramInboxRepository } from "@modules/instagram/test/mock-instagram.repositories";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import { ReceiveInstagramWebhookUseCase } from "./receive-instagram-webhook.use-case";

const sign = (body: Buffer, secret = "app-secret"): string =>
  `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

function setup(overrides: Partial<AppConfig> = {}) {
  const inbox = mockInstagramInboxRepository();
  const queues = mockQueueProvider();
  const { config } = makeInstagramContext(overrides);
  return {
    inbox,
    queues,
    sut: new ReceiveInstagramWebhookUseCase(inbox, queues, config),
  };
}

describe("ReceiveInstagramWebhookUseCase", () => {
  it.each([
    ["our token", "subscribe", "verify-token", true],
    ["another token", "subscribe", "verify-tokem", false],
    ["several tokens", "subscribe", ["verify-token"], false],
    ["another mode", "unsubscribe", "verify-token", false],
  ])("verify with %s", (_name, mode, token, expected) => {
    expect(setup().sut.verify(mode, token)).toBe(expected);
  });

  it("refuses everything without a verify token of ours", () => {
    const { sut } = setup({ META_WEBHOOK_VERIFY_TOKEN: undefined });
    expect(sut.verify("subscribe", "undefined")).toBe(false);
  });

  // Not how JSON.stringify writes it: only these bytes have this signature.
  const body = Buffer.from('{ "object":"instagram",  "entry":[] }\n');

  it("saves exactly what arrived, then announces it", async () => {
    const { sut, inbox, queues } = setup();
    await sut.execute(body, sign(body));
    expect(inbox.saveEvent).toHaveBeenCalledWith(
      createHash("sha256").update(body).digest("hex"),
      body.toString("utf8"),
    );
    expect(queues.announce).toHaveBeenCalledWith(INSTAGRAM_EVENT_QUEUE, {
      eventId: "event-1",
    });
  });

  it("an identical delivery is not announced again", async () => {
    const { sut, inbox, queues } = setup();
    inbox.saveEvent.mockResolvedValue(null);
    await sut.execute(body, sign(body));
    expect(queues.announce).not.toHaveBeenCalled();
  });

  it.each([
    ["another secret", (b: Buffer) => sign(b, "other")],
    ["a changed body", () => sign(Buffer.from("{}"))],
    ["no signature", () => undefined],
  ])("refuses %s and saves nothing", async (_name, signature) => {
    const { sut, inbox } = setup();
    await expect(sut.execute(body, signature(body))).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
    expect(inbox.saveEvent).not.toHaveBeenCalled();
  });

  it("also takes the signature of the Instagram app's secret", async () => {
    const { sut, inbox } = setup({ INSTAGRAM_APP_SECRET: "instagram-secret" });
    inbox.saveEvent.mockResolvedValue("event-1");
    await sut.execute(body, sign(body, "instagram-secret"));
    expect(inbox.saveEvent).toHaveBeenCalled();
  });

  it("refuses everything without the app's secret", async () => {
    const { sut } = setup({ META_APP_SECRET: undefined });
    await expect(sut.execute(body, sign(body))).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });
});
