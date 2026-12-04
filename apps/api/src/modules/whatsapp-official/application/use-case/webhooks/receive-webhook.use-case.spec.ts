import { createHmac } from "node:crypto";
import { UnauthorizedError } from "@shared/error";
import type { AppConfig } from "@shared/provider/app-config.interface";
import {
  loggedText,
  makeOfficialContext,
} from "@modules/whatsapp-official/test/official.sut";
import type { ApplyWebhookUseCase } from "./apply-webhook.use-case";
import { ReceiveWebhookUseCase } from "./receive-webhook.use-case";

const sign = (body: Buffer, secret = "app-secret"): string =>
  `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

function setup(overrides: Partial<AppConfig> = {}) {
  const apply = {
    execute: vi.fn<ApplyWebhookUseCase["execute"]>().mockResolvedValue(),
  };
  const { config, logger } = makeOfficialContext(overrides);
  return {
    apply,
    logger,
    sut: new ReceiveWebhookUseCase(
      apply as unknown as ApplyWebhookUseCase,
      config,
      logger,
    ),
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
    const body = Buffer.from(
      '{ "object":"whatsapp_business_account",  "entry":[{"id":"100","changes":[{"field":"account_update","value":{"name":"Jo\\u00e3o ☕"}}]}] }\n',
    );

    it("applies what the body says before it answers", async () => {
      const { sut, apply } = setup();
      let isApplied = false;
      apply.execute.mockImplementation(async () => {
        await Promise.resolve();
        isApplied = true;
      });

      await sut.execute(body, sign(body));

      expect(isApplied).toBe(true);
      expect(apply.execute).toHaveBeenCalledExactlyOnceWith([
        { kind: "account", wabaId: "100" },
      ]);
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
    ])("applies nothing with %s", async (_name, signature) => {
      const { sut, apply } = setup();
      await expect(sut.execute(body, signature)).rejects.toBeInstanceOf(
        UnauthorizedError,
      );
      expect(apply.execute).not.toHaveBeenCalled();
    });

    it.each(["", "undefined"])(
      "accepts nobody without our secret, not even who signs with %j",
      async (secret) => {
        const { sut, apply } = setup({ META_APP_SECRET: undefined });
        await expect(
          sut.execute(body, sign(body, secret)),
        ).rejects.toBeInstanceOf(UnauthorizedError);
        expect(apply.execute).not.toHaveBeenCalled();
      },
    );

    it("applies the same delivery again: every item is safe to repeat", async () => {
      const { sut, apply } = setup();
      await sut.execute(body, sign(body));
      await sut.execute(body, sign(body));
      expect(apply.execute).toHaveBeenCalledTimes(2);
    });

    it("makes Meta send it again when something could not be applied", async () => {
      const { sut, apply } = setup();
      apply.execute.mockRejectedValue(new Error("no database"));
      await expect(sut.execute(body, sign(body))).rejects.toThrow(
        "no database",
      );
    });

    it.each([
      ["empty", ""],
      ["still sealed", "v1.segredo"],
      ["not JSON", "segredo {"],
      ["not a webhook of ours", JSON.stringify({ object: "instagram" })],
    ])(
      "answers a signed body that is %s, which no new delivery would fix",
      async (_name, text) => {
        const { sut, apply, logger } = setup();
        const unreadable = Buffer.from(text);
        await expect(
          sut.execute(unreadable, sign(unreadable)),
        ).resolves.toBeUndefined();
        expect(apply.execute).not.toHaveBeenCalled();
        expect(logger.error).toHaveBeenCalledOnce();
        expect(loggedText(logger)).not.toContain("segredo");
      },
    );
  });
});
