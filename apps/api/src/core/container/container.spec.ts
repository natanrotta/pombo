import { container } from "tsyringe";
import "@core/container";
import { ChannelRegistry } from "@modules/conversations/application/service/channel-registry.service";
import { MarkChatReadUseCase } from "@modules/conversations/application/use-case/conversations/mark-chat-read.use-case";
import { SendChatReadReceiptUseCase } from "@modules/conversations/application/use-case/conversations/send-chat-read-receipt.use-case";

describe("the container", () => {
  // The channels mark chats read, and a read sends its receipts through the
  // channels: a cycle that only shows when the app resolves it.
  it("builds the channels and the read receipts, which need each other", () => {
    expect(() => container.resolve(ChannelRegistry)).not.toThrow();
    expect(() => container.resolve(MarkChatReadUseCase)).not.toThrow();
    expect(() => container.resolve(SendChatReadReceiptUseCase)).not.toThrow();
  });
});
