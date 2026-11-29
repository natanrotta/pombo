import { type Page, type Locator } from "@playwright/test";

/** Page Object for `/inbox` (Conversations module): the list, the open
 *  conversation and the reply. */
export class InboxPage {
  readonly page: Page;
  readonly thread: Locator;
  readonly replyInput: Locator;
  readonly sendButton: Locator;
  readonly retryButton: Locator;
  readonly blockedNotice: Locator;

  constructor(page: Page) {
    this.page = page;
    this.thread = page.getByRole("log");
    this.replyInput = page.getByRole("textbox", { name: /^responder$|^reply$/i });
    this.sendButton = page.getByRole("button", {
      name: /^enviar mensagem$|^send message$/i,
    });
    this.retryButton = this.thread.getByRole("button", {
      name: /tentar de novo|try again/i,
    });
    this.blockedNotice = page.getByText(
      /este número não pode enviar agora|this number cannot send now/i,
    );
  }

  async goto() {
    await this.page.goto("/inbox");
  }

  async openChat(name: string) {
    await this.page.getByRole("button", { name }).click();
  }

  /** Enter sends (Shift+Enter breaks the line). */
  async reply(text: string) {
    await this.replyInput.fill(text);
    await this.replyInput.press("Enter");
  }
}
