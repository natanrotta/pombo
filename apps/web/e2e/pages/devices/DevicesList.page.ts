import { type Page, type Locator, expect } from "@playwright/test";

/** The `/devices` list: stats, search, the device grid, the create modal
 *  (three steps: type → form → one-time secret reveal) and the delete confirm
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
  readonly instagramIdInput: Locator;
  readonly createNameInput: Locator;
  readonly tokenInput: Locator;
  readonly tokenFormatError: Locator;
  readonly wabaIdInput: Locator;
  readonly phoneIdInput: Locator;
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
    this.emptyState = page.getByText(/nenhum dispositivo ainda|no devices yet/i);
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
      /não está configurado neste servidor|it is not set up on this server/i,
    );
    // Its description changes when the server has no Instagram.
    this.instagramTypeOption = this.modal.getByRole("button", {
      name: /^instagram/i,
    });
    this.instagramDisabledText = this.modal.getByText(
      /o instagram está desligado neste servidor|instagram is turned off on this server/i,
    );
    this.instagramIdInput = this.modal.getByLabel(
      /^id da conta do instagram$|^instagram account id$/i,
    );
    this.tokenInput = this.modal.getByLabel(/^token de acesso$|^access token$/i);
    this.tokenFormatError = this.modal.getByText(
      /de 20 a 1000 caracteres|20 to 1000 characters/i,
    );
    this.wabaIdInput = this.modal.getByLabel(/\(waba\)/i);
    this.phoneIdInput = this.modal.getByLabel(
      /^id do número de telefone$|^phone number id$/i,
    );
    this.createNameInput = this.modal.getByLabel(/nome do dispositivo|device name/i);
    this.createSubmitButton = this.modal.getByRole("button", { name: /^criar$|^create$/i });
    this.createNameError = this.modal.getByText(/informe um nome|enter a name/i);
    this.secretValueField = this.modal.getByLabel(/segredo do webhook|webhook secret/i);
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

  async fillOfficialForm(form: {
    name: string;
    token: string;
    wabaId: string;
    phoneId: string;
  }): Promise<void> {
    await this.createNameInput.fill(form.name);
    await this.tokenInput.fill(form.token);
    await this.wabaIdInput.fill(form.wabaId);
    await this.phoneIdInput.fill(form.phoneId);
  }

  async chooseInstagramType(): Promise<void> {
    await this.instagramTypeOption.click();
  }

  async fillInstagramForm(form: {
    name: string;
    instagramId: string;
    token: string;
  }): Promise<void> {
    await this.createNameInput.fill(form.name);
    await this.instagramIdInput.fill(form.instagramId);
    await this.tokenInput.fill(form.token);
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
    await this.page.getByRole("menuitem", { name: /^excluir$|^delete$/i }).click();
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
    await expect(this.cardByName(name).first()).not.toBeVisible({ timeout: 10000 });
  }
}
