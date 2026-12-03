import { type Page, type Locator, expect } from "@playwright/test";

/** The `/devices` list: stats, search, the device grid, the create modal
 *  (three steps: type → a QR number's name or Meta's login → one-time secret
 *  reveal) and the delete confirm
 *  dialog. */
export class DevicesListPage {
  readonly page: Page;
  readonly pageTitle: Locator;
  readonly addButton: Locator;
  readonly searchInput: Locator;
  readonly emptyState: Locator;
  readonly noResultsState: Locator;
  readonly deviceCards: Locator;

  readonly modal: Locator;
  readonly whatsAppTypeOption: Locator;
  readonly officialTypeOption: Locator;
  readonly officialDisabledText: Locator;
  readonly instagramTypeOption: Locator;
  readonly instagramDisabledText: Locator;
  readonly createNameInput: Locator;
  readonly facebookLoginButton: Locator;
  readonly signupGuide: Locator;
  readonly nextSteps: Locator;
  readonly createSubmitButton: Locator;
  readonly createNameError: Locator;
  readonly secretValueField: Locator;
  readonly secretGoToDeviceButton: Locator;

  readonly confirmDialog: Locator;
  readonly confirmDeleteButton: Locator;
  readonly confirmCancelButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.pageTitle = page.getByRole("heading", {
      level: 1,
      name: /dispositivos|devices/i,
    });
    // The header button; the empty state repeats the same label.
    this.addButton = page.getByTestId("devices-add");
    this.searchInput = page.getByTestId("filter-bar-search");
    this.emptyState = page.getByText(
      /nenhum dispositivo ainda|no devices yet/i,
    );
    this.noResultsState = page.getByText(/nenhum resultado|no results/i);
    this.deviceCards = page.getByTestId("entity-card");

    this.modal = page.getByTestId("app-modal");
    // The whole card is the button, so its description is part of its name.
    this.whatsAppTypeOption = this.modal.getByRole("button", {
      name: /^whatsapp (conecte|connect)/i,
    });
    this.officialTypeOption = this.modal.getByRole("button", {
      name: /^whatsapp (oficial|official)/i,
    });
    this.officialDisabledText = this.modal.getByText(
      /^não está configurado neste servidor|^not set up on this server/i,
    );
    // Its description changes when the server has no Instagram.
    this.instagramTypeOption = this.modal.getByRole("button", {
      name: /^instagram/i,
    });
    this.instagramDisabledText = this.modal.getByText(
      /o instagram não está configurado neste servidor|instagram is not set up on this server/i,
    );
    this.facebookLoginButton = this.modal.getByRole("button", {
      name: /logar com facebook|log in with facebook/i,
    });
    this.signupGuide = this.modal.getByTestId("meta-signup-guide");
    this.nextSteps = this.modal.getByTestId("meta-next-steps");
    this.createNameInput = this.modal.getByLabel(
      /nome do dispositivo|device name/i,
    );
    this.createSubmitButton = this.modal.getByRole("button", {
      name: /^criar$|^create$/i,
    });
    this.createNameError = this.modal.getByText(
      /informe um nome|enter a name/i,
    );
    this.secretValueField = this.modal.getByLabel(
      /segredo do webhook|webhook secret/i,
    );
    this.secretGoToDeviceButton = this.modal.getByRole("button", {
      name: /ir para o dispositivo|go to device/i,
    });

    this.confirmDialog = page.getByRole("alertdialog");
    this.confirmDeleteButton = this.confirmDialog.getByRole("button", {
      name: /^excluir$|^delete$/i,
    });
    this.confirmCancelButton = this.confirmDialog.getByRole("button", {
      name: /^cancelar$|^cancel$/i,
    });
  }

  async goto(): Promise<void> {
    await this.page.goto("/devices");
  }

  async search(term: string): Promise<void> {
    await this.searchInput.fill(term);
    // The list's own debounce is 300ms (`useDebounce(search, 300)` in
    // DevicesListPage.tsx); 500ms is the project's documented search-wait
    // convention and comfortably clears it.
    await this.page.waitForTimeout(500);
  }

  async clearSearch(): Promise<void> {
    await this.searchInput.fill("");
    await this.page.waitForTimeout(500);
  }

  async clickAdd(): Promise<void> {
    await this.addButton.click();
  }

  async chooseWhatsAppType(): Promise<void> {
    await this.whatsAppTypeOption.click();
  }

  async chooseOfficialType(): Promise<void> {
    await this.officialTypeOption.click();
  }

  async chooseInstagramType(): Promise<void> {
    await this.instagramTypeOption.click();
  }

  /**
   * Answers Meta's SDK (connect.facebook.net) with a stand-in whose login hands
   * back `authResponse` at once: the e2e browser cannot sign in to Facebook.
   */
  async stubFacebookLogin(
    authResponse: { accessToken: string } | null,
  ): Promise<void> {
    const answer = JSON.stringify({ authResponse });
    await this.page.route("https://connect.facebook.net/**", (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `window.FB = { init: function () {}, login: function (cb) { cb(${answer}); } };
window.fbAsyncInit && window.fbAsyncInit();`,
      }),
    );
  }

  async logInWithFacebook(): Promise<void> {
    await expect(this.facebookLoginButton).toBeEnabled();
    await this.facebookLoginButton.click();
  }

  async fillCreateName(name: string): Promise<void> {
    await this.createNameInput.fill(name);
  }

  async submitCreateForm(): Promise<void> {
    await this.createSubmitButton.click();
  }

  async goToDeviceFromSecret(): Promise<void> {
    await this.secretGoToDeviceButton.click();
  }

  cardByName(name: string): Locator {
    return this.deviceCards.filter({ hasText: name });
  }

  async openCardActions(name: string): Promise<void> {
    await this.cardByName(name)
      .first()
      .getByRole("button", { name: /ações|actions/i })
      .click();
  }

  async deleteFromList(name: string): Promise<void> {
    await this.openCardActions(name);
    await this.page
      .getByRole("menuitem", { name: /^excluir$|^delete$/i })
      .click();
  }

  async confirmDelete(): Promise<void> {
    await this.confirmDeleteButton.click();
  }

  async cancelDelete(): Promise<void> {
    await this.confirmCancelButton.click();
  }

  async openDevice(name: string): Promise<void> {
    await this.cardByName(name).first().click();
  }

  async expectDeviceVisible(name: string): Promise<void> {
    await expect(this.cardByName(name).first()).toBeVisible();
  }

  async expectDeviceNotVisible(name: string): Promise<void> {
    await expect(this.cardByName(name).first()).not.toBeVisible({
      timeout: 10000,
    });
  }
}
