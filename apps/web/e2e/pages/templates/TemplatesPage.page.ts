import { type Page, type Locator } from "@playwright/test";

type Filter = "status" | "language" | "category";

const FILTER_LABELS: Record<Filter, RegExp> = {
  status: /filtrar por status|filter by status/i,
  language: /filtrar por idioma|filter by language/i,
  category: /filtrar por categoria|filter by category/i,
};

/** Page Object for `/templates`: the device, the import and the list. */
export class TemplatesPage {
  readonly page: Page;
  readonly pageTitle: Locator;
  readonly deviceSelect: Locator;
  readonly syncButton: Locator;
  readonly searchInput: Locator;
  readonly noResultsState: Locator;
  readonly noDeviceState: Locator;
  readonly goToDevicesButton: Locator;
  readonly syncFailedTitle: Locator;

  constructor(page: Page) {
    this.page = page;
    this.pageTitle = page.getByRole("heading", {
      level: 1,
      name: /^modelos$|^templates$/i,
    });
    this.deviceSelect = page.getByRole("combobox", {
      name: /^dispositivo oficial$|^official device$/i,
    });
    this.syncButton = page.getByRole("button", {
      name: /^atualizar modelos$|^update templates$/i,
    });
    this.searchInput = page.getByTestId("filter-bar-search");
    this.noResultsState = page.getByText(/nenhum resultado|no results/i);
    this.noDeviceState = page.getByText(
      /^nenhum dispositivo oficial$|^no official device$/i,
    );
    this.goToDevicesButton = page.getByRole("button", {
      name: /ir para dispositivos|go to devices/i,
    });
    this.syncFailedTitle = page.getByText(
      /^a atualização falhou$|^the update failed$/i,
    );
  }

  async goto(deviceId?: string) {
    await this.page.goto(
      deviceId ? `/templates?device=${deviceId}` : "/templates",
    );
  }

  template(name: string): Locator {
    return this.page.getByText(name, { exact: true });
  }

  /** How many templates the running import has saved. */
  progress(saved: number): Locator {
    return this.page.getByText(
      new RegExp(`${saved} (modelos salvos|templates saved)`, "i"),
    );
  }

  /** Chooses by Meta's own value, which is not translated. */
  async filterBy(filter: Filter, value: string) {
    await this.page
      .getByRole("combobox", { name: FILTER_LABELS[filter] })
      .selectOption(value);
  }

  async search(term: string) {
    await this.searchInput.fill(term);
    // The list waits 300ms; 500ms is the suite's convention for a search.
    await this.page.waitForTimeout(500);
  }
}
