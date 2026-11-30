import { type Page, type Locator } from "@playwright/test";

/** Page Object for `/approvals` (Messaging module): the sends that need a
 *  person. */
export class ApprovalsPage {
  readonly page: Page;
  /** A card has no role of its own: each one carries
   *  `data-cy="review-message"`. */
  readonly messageCards: Locator;

  constructor(page: Page) {
    this.page = page;
    this.messageCards = page.getByTestId("review-message");
  }

  async goto() {
    await this.page.goto("/approvals");
  }

  cardByText(text: string): Locator {
    return this.messageCards.filter({ hasText: text });
  }

  async approve(text: string) {
    await this.cardByText(text)
      .getByRole("button", { name: /^aprovar$|^approve$/i })
      .click();
  }

  async reject(text: string) {
    await this.cardByText(text)
      .getByRole("button", { name: /^recusar$|^reject$/i })
      .click();
  }
}
