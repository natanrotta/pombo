import { type Page, type Locator } from "@playwright/test";

/** Page Object for `/inbox` (Conversations module): the list, the open
 *  conversation and the reply. */
export class InboxPage {
  readonly page: Page;
  readonly deviceFilter: Locator;
  readonly thread: Locator;
  readonly replyInput: Locator;
  readonly sendButton: Locator;
  readonly retryButton: Locator;
  readonly blockedNotice: Locator;

  // Official chats only
  readonly windowTimer: Locator;
  readonly windowClosedTitle: Locator;
  readonly attachButton: Locator;
  readonly uploadProgress: Locator;
  readonly cancelUploadButton: Locator;
  readonly chooseTemplateButton: Locator;
  readonly templateModal: Locator;
  readonly sendTemplateButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.deviceFilter = page.getByRole("button", {
      name: /^(filtrar por dispositivo|filter by device)/i,
    });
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

    this.windowTimer = page.getByRole("timer");
    this.windowClosedTitle = page.getByText(
      /^só um modelo pode ser enviado$|^only a template can be sent$/i,
    );
    this.attachButton = page.getByRole("button", {
      name: /^anexar arquivo$|^attach a file$/i,
    });
    this.uploadProgress = page.getByRole("progressbar");
    this.cancelUploadButton = page.getByRole("button", {
      name: /cancelar o envio do arquivo|cancel the upload/i,
    });
    // It is in the composer, in the notice of a closed window and in a message
    // that failed: scope it.
    this.chooseTemplateButton = page.getByRole("button", {
      name: /^escolher modelo$|^choose a template$/i,
    });
    this.templateModal = page.getByTestId("app-modal");
    this.sendTemplateButton = this.templateModal.getByRole("button", {
      name: /^enviar modelo$|^send template$/i,
    });
  }

  async goto() {
    await this.page.goto("/inbox");
  }

  async openChat(name: string) {
    await this.page.getByRole("button", { name }).click();
  }

  async filterByDevice(name: string) {
    await this.deviceFilter.click();
    // Its name starts with the type of the device.
    await this.page
      .getByRole("menuitemradio", { name: new RegExp(`${name}$`) })
      .click();
  }

  /** Opens the file picker of the composer, as a person does. */
  async attach(file: { name: string; mimeType: string; buffer: Buffer }) {
    const chooser = this.page.waitForEvent("filechooser");
    await this.attachButton.click();
    await (await chooser).setFiles(file);
  }

  /** The message that has this text. */
  messageWith(text: string | RegExp): Locator {
    return this.thread.getByRole("listitem").filter({ hasText: text });
  }

  async chooseTemplate(name: string) {
    await this.templateModal.getByRole("button", { name }).click();
  }

  async fillTemplateVariable(name: RegExp, value: string) {
    await this.templateModal.getByRole("textbox", { name }).fill(value);
  }

  /** The chats of a device, by its name. In the list: the filter has it too. */
  chatOf(device: string): Locator {
    return this.page.getByRole("listitem").getByRole("button", {
      name: new RegExp(`(dispositivo|device): ${device}`, "i"),
    });
  }

  /** The scroll of the conversation is reversed: 0 is the newest message. */
  async scrollToOldest() {
    await this.thread.evaluate((element) => {
      element.scrollTop = -element.scrollHeight;
    });
  }

  /** Enter sends (Shift+Enter breaks the line). */
  async reply(text: string) {
    await this.replyInput.fill(text);
    await this.replyInput.press("Enter");
  }
}
