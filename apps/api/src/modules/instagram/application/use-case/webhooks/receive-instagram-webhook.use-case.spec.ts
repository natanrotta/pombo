import { createHmac } from "node:crypto";
import { UnauthorizedError } from "@shared/error";
import type { AppConfig } from "@shared/provider/app-config.interface";
import { makeInstagramContext } from "@modules/instagram/test/instagram.sut";
import type { ApplyInstagramWebhookUseCase } from "./apply-instagram-webhook.use-case";
import { ReceiveInstagramWebhookUseCase } from "./receive-instagram-webhook.use-case";

const sign = (body: Buffer, secret = "app-secret"): string =>
  `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

function setup(overrides: Partial<AppConfig> = {}) {
  const apply = {
    execute: vi
      .fn<ApplyInstagramWebhookUseCase["execute"]>()
      .mockResolvedValue(),
  };
  const { config, logger } = makeInstagramContext(overrides);
  return {
    apply,
    logger,
    sut: new ReceiveInstagramWebhookUseCase(
      apply as unknown as ApplyInstagramWebhookUseCase,
      config,
      logger,
    ),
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
  const body = Buffer.from(
    '{ "object":"instagram",  "entry":[{"id":"1","time":1,"changes":[{"field":"comments","value":{"text":"segredo"}}]}] }\n',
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
      { kind: "invalid", field: "comments" },
    ]);
  });

  it("applies an identical delivery again: every item is safe to repeat", async () => {
    const { sut, apply } = setup();
    await sut.execute(body, sign(body));
    await sut.execute(body, sign(body));
    expect(apply.execute).toHaveBeenCalledTimes(2);
  });

  it("makes Meta send it again when something could not be applied", async () => {
    const { sut, apply } = setup();
    apply.execute.mockRejectedValue(new Error("no database"));
    await expect(sut.execute(body, sign(body))).rejects.toThrow("no database");
  });

  it.each([
    ["another secret", (b: Buffer) => sign(b, "other")],
    ["a changed body", () => sign(Buffer.from("{}"))],
    ["no signature", () => undefined],
  ])("refuses %s and applies nothing", async (_name, signature) => {
    const { sut, apply } = setup();
    await expect(sut.execute(body, signature(body))).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
    expect(apply.execute).not.toHaveBeenCalled();
  });

  it("refuses everything without the app's secret", async () => {
    const { sut, apply } = setup({ META_APP_SECRET: undefined });
    await expect(sut.execute(body, sign(body))).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
    expect(apply.execute).not.toHaveBeenCalled();
  });

  it.each([
    ["empty", ""],
    ["not JSON", "segredo {"],
    [
      "not a webhook of ours",
      JSON.stringify({ object: "whatsapp_business_account", entry: [] }),
    ],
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
      expect(JSON.stringify(logger.error.mock.calls)).not.toContain("segredo");
    },
  );
});
