import { type Page, type Locator } from "@playwright/test";

/** The `/comments` screen: the comments and mentions of the Instagram
 *  accounts, their filters, pagination and the reply modal. */
export class InteractionsPage {
  readonly page: Page;
  readonly pageTitle: Locator;
  readonly accountFilter: Locator;
  readonly kindFilter: Locator;
  readonly loadMoreButton: Locator;
  readonly emptyState: Locator;
  readonly noAccountState: Locator;
  /** Every card: an item with the actions of a comment (replies are items too,
   *  with none). */
  readonly cards: Locator;

  readonly replyModal: Locator;
  readonly replyInput: Locator;
  readonly replySendButton: Locator;
  readonly replyCounter: Locator;
  readonly replyTooLongError: Locator;

  constructor(page: Page) {
    this.page = page;
    this.pageTitle = page.getByRole("heading", {
      level: 1,
      name: /^comentários e menções$|^comments and mentions$/i,
    });
    this.accountFilter = page.getByRole("combobox", {
      name: /^conta$|^account$/i,
    });
    this.kindFilter = page.getByRole("combobox", { name: /^tipo$|^kind$/i });
    this.loadMoreButton = page.getByRole("button", {
      name: /^carregar mais$|^load more$/i,
    });
    this.emptyState = page.getByText(
      /nenhum comentário ainda|no comments yet/i,
    );
    this.noAccountState = page.getByText(
      /nenhuma conta do instagram|no instagram account/i,
    );
    this.cards = page.getByRole("listitem").filter({
      has: page.getByRole("button", {
        name: /responder em público|reply in public/i,
      }),
    });

    this.replyModal = page.getByTestId("app-modal");
    this.replyInput = this.replyModal.getByRole("textbox", {
      name: /^resposta$|^reply$/i,
    });
    this.replySendButton = this.replyModal.getByRole("button", {
      name: /^enviar$|^send$/i,
    });
    this.replyCounter = this.replyModal.getByText(
      /\d+\/\d+ (bytes|caracteres|characters)/i,
    );
    this.replyTooLongError = this.replyModal.getByText(
      /use até \d+ bytes|use up to \d+ bytes/i,
    );
  }

  async goto(): Promise<void> {
    await this.page.goto("/comments");
  }

  card(text: string): Locator {
    return this.cards.filter({ hasText: text });
  }

  async openPublicReply(text: string): Promise<void> {
    await this.card(text)
      .getByRole("button", { name: /responder em público|reply in public/i })
      .click();
  }

  async openPrivateReply(text: string): Promise<void> {
    await this.card(text)
      .getByRole("button", { name: /responder no privado|reply in private/i })
      .click();
  }

  async toggleHidden(text: string): Promise<void> {
    await this.card(text)
      .getByRole("button", { name: /^(ocultar|mostrar|hide|show)$/i })
      .click();
  }

  async sendReply(reply: string): Promise<void> {
    await this.replyInput.fill(reply);
    await this.replySendButton.click();
  }
}
