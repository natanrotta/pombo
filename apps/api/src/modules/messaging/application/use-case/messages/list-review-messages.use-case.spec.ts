import { ListReviewMessagesUseCase } from "./list-review-messages.use-case";
import { InMemoryConversationsRepository } from "@modules/conversations/test/in-memory-conversations.repository";
import { InMemoryOutboxRepository } from "@modules/messaging/test/in-memory-outbox.repository";

describe("ListReviewMessagesUseCase", () => {
  const outbox = new InMemoryOutboxRepository();
  const conversations = new InMemoryConversationsRepository();
  const sut = new ListReviewMessagesUseCase(outbox, conversations);
  outbox.accountOf.set("d1", "a").set("d2", "b");
  conversations.addChat({
    deviceId: "d1",
    jid: "ana@lid",
    phone: "5511",
    name: "Ana",
  });

  it("lists what needs a person, and who it would go to", async () => {
    outbox.seed({ deviceId: "d1", status: "HELD", toJid: "ana@lid" });
    outbox.seed({
      deviceId: "d1",
      status: "UNCERTAIN",
      toJid: "5522@s.whatsapp.net",
    });
    outbox.seed({ deviceId: "d1", status: "PENDING" });
    outbox.seed({ deviceId: "d2", status: "HELD" });

    const result = await sut.execute("a");

    expect(result.map(({ status, recipient }) => [status, recipient])).toEqual([
      ["HELD", { jid: "ana@lid", phone: "5511", name: "Ana" }],
      ["UNCERTAIN", { jid: "5522@s.whatsapp.net", phone: "5522", name: null }],
    ]);
  });
});
