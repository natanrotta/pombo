import { createHash, createHmac } from "node:crypto";
import { mockQueueProvider } from "@test/mocks";
import { UnauthorizedError } from "@shared/error";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { WEBHOOK_EVENT_QUEUE } from "@modules/whatsapp-official/domain/value-object/official-queues";
import { mockOfficialInboxRepository } from "@modules/whatsapp-official/test/mock-official.repositories";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { ReceiveWebhookUseCase } from "./receive-webhook.use-case";

const sign = (body: Buffer, secret = "app-secret"): string =>
  `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

function setup(overrides: Partial<AppConfig> = {}) {
  const inbox = mockOfficialInboxRepository();
  const queues = mockQueueProvider();
  const { config } = makeOfficialContext(overrides);
  return {
    inbox,
    queues,
    sut: new ReceiveWebhookUseCase(inbox, queues, config),
  };
}

describe("ReceiveWebhookUseCase", () => {
  describe("verify", () => {
    it("accepts our token", () => {
      expect(setup().sut.verify("subscribe", "verify-token")).toBe(true);
    });

    it.each([
      ["another token", "subscribe", "verify-tokem"],
      ["a shorter one", "subscribe", "verify"],
      ["an empty one", "subscribe", ""],
      ["no token", "subscribe", undefined],
      ["several tokens", "subscribe", ["verify-token"]],
      ["another mode", "unsubscribe", "verify-token"],
      ["no mode", undefined, "verify-token"],
    ])("refuses %s", (_name, mode, token) => {
      expect(setup().sut.verify(mode, token)).toBe(false);
    });

    it.each([undefined, ""])("refuses everything without ours", (token) => {
      const { sut } = setup({ META_WEBHOOK_VERIFY_TOKEN: undefined });
      expect(sut.verify("subscribe", token)).toBe(false);
      expect(sut.verify("subscribe", "undefined")).toBe(false);
    });
  });

  describe("execute", () => {
    // Not how JSON.stringify writes it: only these bytes have this signature.
    const body = Buffer.from('{ "object":"x",  "name":"Jo\\u00e3o ☕" }\n');

    it("saves exactly what arrived, and then announces it", async () => {
      const { sut, inbox, queues } = setup();
      inbox.saveEvent.mockImplementation(async () => {
        expect(queues.announce).not.toHaveBeenCalled();
        return "event-1";
      });

      await sut.execute(body, sign(body));

      expect(inbox.saveEvent).toHaveBeenCalledExactlyOnceWith(
        createHash("sha256").update(body).digest("hex"),
        body.toString("utf8"),
      );
      expect(queues.announce).toHaveBeenCalledExactlyOnceWith(
        WEBHOOK_EVENT_QUEUE,
        { eventId: "event-1" },
      );
    });

    it.each([
      ["no signature", undefined],
      ["an empty one", ""],
      ["only its name", "sha256="],
      ["only its value", sign(body).slice("sha256=".length)],
      ["a shorter one", sign(body).slice(0, -1)],
      ["a longer one", `${sign(body)}0`],
      ["one with another secret", sign(body, "another-secret")],
      ["the one of another body", sign(Buffer.from("{}"))],
      [
        "the one of the same JSON, written in another way",
        sign(Buffer.from(JSON.stringify(JSON.parse(body.toString())))),
      ],
      ["another algorithm", sign(body).replace("sha256", "sha1")],
    ])("saves nothing with %s", async (_name, signature) => {
      const { sut, inbox, queues } = setup();
      await expect(sut.execute(body, signature)).rejects.toBeInstanceOf(
        UnauthorizedError,
      );
      expect(inbox.saveEvent).not.toHaveBeenCalled();
      expect(queues.announce).not.toHaveBeenCalled();
    });

    it.each(["", "undefined"])(
      "accepts nobody without our secret, not even who signs with %j",
      async (secret) => {
        const { sut, inbox } = setup({ META_APP_SECRET: undefined });
        await expect(
          sut.execute(body, sign(body, secret)),
        ).rejects.toBeInstanceOf(UnauthorizedError);
        expect(inbox.saveEvent).not.toHaveBeenCalled();
      },
    );

    it("does not announce the same delivery again", async () => {
      const { sut, inbox, queues } = setup();
      inbox.saveEvent.mockResolvedValue(null);
      await expect(sut.execute(body, sign(body))).resolves.toBeUndefined();
      expect(queues.announce).not.toHaveBeenCalled();
    });

    it("does not make Meta wait for Redis", async () => {
      const { sut, queues } = setup();
      queues.announce.mockReturnValue(new Promise(() => {})); // never ends
      await expect(sut.execute(body, sign(body))).resolves.toBeUndefined();
    });

    it("makes Meta send it again when it could not be saved", async () => {
      const { sut, inbox, queues } = setup();
      inbox.saveEvent.mockRejectedValue(new Error("no database"));
      await expect(sut.execute(body, sign(body))).rejects.toThrow(
        "no database",
      );
      expect(queues.announce).not.toHaveBeenCalled();
    });
  });
});
