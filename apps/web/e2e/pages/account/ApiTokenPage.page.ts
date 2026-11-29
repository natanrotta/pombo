import {
  type Page,
  type Locator,
  type Download,
  expect,
} from "@playwright/test";

/** Page Object for `/api` (Account module): the API tokens (create, reveal
 *  once, revoke), the connection guide and the Postman collection. */
export class ApiTokenPage {
  readonly page: Page;
  readonly pageTitle: Locator;
  /** The header button or, with no token yet, the empty state's. */
  readonly newTokenButton: Locator;
  /** A card has no role of its own: each one carries `data-cy="api-token"`. */
  readonly tokenCards: Locator;

  // Create, then reveal
  readonly modal: Locator;
  readonly nameInput: Locator;
  readonly readScope: Locator;
  readonly sendScope: Locator;
  readonly recipientsInput: Locator;
  readonly mediaUrlsOption: Locator;
  readonly submitButton: Locator;
  readonly nameError: Locator;
  readonly scopeError: Locator;
  readonly recipientsError: Locator;
  /** For a moment, the create modal is still fading out next to this one. */
  readonly revealModal: Locator;
  readonly revealTokenInput: Locator;
  readonly revealCopyButton: Locator;
  readonly revealCloseButton: Locator;

  // Revoke confirmation
  readonly confirmDialog: Locator;
  readonly confirmConfirmButton: Locator;
  readonly confirmCancelButton: Locator;

  readonly downloadCollectionButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.pageTitle = page.getByRole("heading", {
      level: 1,
      name: /^api e mcp$|^api and mcp$/i,
    });
    this.newTokenButton = page.getByRole("button", {
      name: /^novo token$|^new token$/i,
    });
    this.tokenCards = page.getByTestId("api-token");

    this.modal = page.getByTestId("app-modal");
    this.nameInput = this.modal.getByLabel(/^nome$|^name$/i);
    this.readScope = this.modal.getByRole("checkbox", { name: /^ler|^read/i });
    this.sendScope = this.modal.getByRole("checkbox", {
      name: /^enviar ?enviar mensagens|^send ?send messages/i,
    });
    this.recipientsInput = this.modal.getByLabel(
      /para quem ele pode enviar|who it can message/i,
    );
    this.mediaUrlsOption = this.modal.getByRole("checkbox", {
      name: /qualquer link|from any link/i,
    });
    this.submitButton = this.modal.getByRole("button", {
      name: /^criar token$|^create token$|^new token$/i,
    });
    this.nameError = this.modal.getByText(/informe um nome|enter a name/i);
    this.scopeError = this.modal.getByText(
      /escolha pelo menos uma permissão|choose at least one permission/i,
    );
    this.recipientsError = this.modal.getByText(
      /use números com código do país|use numbers with their country code/i,
    );
    this.revealTokenInput = page.getByLabel(/^token de api$|^api token$/i);
    this.revealModal = this.modal.filter({ has: this.revealTokenInput });
    this.revealCopyButton = this.revealModal.getByRole("button", {
      name: /copiar token|copy token/i,
    });
    // `app-modal-primary`: the header's X has the same accessible name
    // ("Fechar"/"Close") as this footer button.
    this.revealCloseButton = this.revealModal.getByTestId("app-modal-primary");

    this.confirmDialog = page.getByRole("alertdialog");
    this.confirmConfirmButton = page.getByTestId("confirm-dialog-confirm");
    this.confirmCancelButton = page.getByTestId("confirm-dialog-cancel");

    this.downloadCollectionButton = page.getByRole("button", {
      name: /baixar collection|download collection/i,
    });
  }

  async goto() {
    await this.page.goto("/api");
  }

  cardByName(name: string): Locator {
    return this.tokenCards.filter({ hasText: name });
  }

  async openCreate() {
    await this.newTokenButton.click();
    await expect(this.nameInput).toBeVisible();
  }

  /** Chakra hides the native checkbox under its own box, so the click goes
   *  through the keyboard, as a screen reader user would do. */
  async toggle(option: Locator) {
    await option.focus();
    await this.page.keyboard.press("Space");
  }

  async submitCreate() {
    await this.submitButton.click();
  }

  async closeReveal() {
    await this.revealCloseButton.click();
    await expect(this.revealTokenInput).not.toBeVisible();
  }

  async clickRevoke(name: string) {
    await this.cardByName(name)
      .getByRole("button", { name: /^revogar$|^revoke$/i })
      .click();
    await expect(this.confirmDialog).toBeVisible();
  }

  async downloadCollection(): Promise<Download> {
    const [download] = await Promise.all([
      this.page.waitForEvent("download"),
      this.downloadCollectionButton.click(),
    ]);
    return download;
  }
}
