import { MetaUnreachableError } from "@modules/whatsapp-official/domain/value-object/meta-error";
import { makeOfficialContext } from "@modules/whatsapp-official/test/official.sut";
import { SendOfficialReadReceiptUseCase } from "./send-official-read-receipt.use-case";

const target = {
  accountId: "account-1",
  deviceId: "device-1",
  chatId: "chat-1",
  jid: null,
  igsid: null,
  windowClosesAt: null,
  messages: [
    { waMessageId: "wamid.9", senderJid: null },
    { waMessageId: "wamid.8", senderJid: null },
  ],
};

function setup() {
  const context = makeOfficialContext();
  const sut = new SendOfficialReadReceiptUseCase(
    context.official,
    context.accounts,
    context.meta,
  );
  return { ...context, sut };
}

describe("SendOfficialReadReceiptUseCase", () => {
  it("tells Meta the newest message read, which covers the ones before", async () => {
    const { sut, meta, accounts } = setup();
    await sut.execute(target);
    expect(accounts.findCredentialsInternal).toHaveBeenCalledWith("device-1");
    expect(meta.callsTo("markRead")).toEqual([
      ["meta-token", "200", "wamid.9"],
    ]);
  });

  it("lets Meta's error reach the queue, which tries again", async () => {
    const { sut, meta } = setup();
    const error = new MetaUnreachableError(true);
    meta.answer("markRead", error);
    await expect(sut.execute(target)).rejects.toBe(error);
  });

  it("does nothing for a device that is gone", async () => {
    const { sut, meta, accounts } = setup();
    accounts.findCredentialsInternal.mockResolvedValue(null);
    await sut.execute(target);
    expect(meta.calls).toEqual([]);
  });
});
