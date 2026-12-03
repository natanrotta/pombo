import { type Page, type Locator } from "@playwright/test";

type WebhookField =
  | "onConnect"
  | "onDisconnect"
  | "onReceive"
  | "onMessageStatus"
  | "onSend"
  | "onComment"
  | "onMention";

const WEBHOOK_FIELD_LABELS: Record<WebhookField, RegExp> = {
  onConnect: /ao conectar|on connect/i,
  onDisconnect: /ao desconectar|on disconnect/i,
  onReceive: /ao receber|on receive/i,
  onMessageStatus: /status da mensagem|message status/i,
  onSend: /ao enviar|on send/i,
  onComment: /ao receber comentário|on comment/i,
  onMention: /ao ser mencionado|on mention/i,
};

/** A single device's `/devices/:id` detail: status/actions header, the
 *  per-event webhooks section (autosave), the QR pairing modal and the
 *  delete confirm dialog. */
export class DeviceDetailPage {
  readonly page: Page;
  /** The breadcrumb link, in the page header (the rail has its own link). */
  readonly devicesBreadcrumb: Locator;
  readonly connectButton: Locator;
  readonly disconnectButton: Locator;
  readonly deleteButton: Locator;

  // Official devices only
  readonly setupTitle: Locator;
  readonly newTokenInput: Locator;
  readonly replaceTokenButton: Locator;
  readonly tokenReplacedToast: Locator;
  readonly accessLostTitle: Locator;
  // Instagram devices only
  readonly instagramAccessLostTitle: Locator;

  readonly qrModal: Locator;
  readonly qrGatewayDisabledTitle: Locator;
  readonly qrErrorText: Locator;
  readonly qrRetryButton: Locator;

  readonly saveButton: Locator;
  readonly webhooksSavedToast: Locator;
  readonly webhookInvalidUrlError: Locator;

  readonly waitingSection: Locator;
  readonly waitingUrlInput: Locator;
  readonly waitingMaxChatsInput: Locator;
  readonly waitingSaveButton: Locator;
  readonly waitingSavedToast: Locator;

  readonly confirmDialog: Locator;
  readonly confirmDeleteButton: Locator;
  readonly confirmCancelButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.devicesBreadcrumb = page
      .getByTestId("page-header")
      .getByRole("link", { name: /^dispositivos$|^devices$/i });
    this.connectButton = page.getByRole("button", {
      name: /^conectar$|^connect$/i,
    });
    this.disconnectButton = page.getByRole("button", {
      name: /^desconectar$|^disconnect$/i,
    });
    this.deleteButton = page.getByRole("button", {
      name: /^excluir$|^delete$/i,
    });

    this.setupTitle = page.getByText(
      /falta configurar o webhook na meta|the webhook still has to be set up at meta/i,
    );
    this.newTokenInput = page.getByLabel(
      /^novo token de acesso$|^new access token$/i,
    );
    this.replaceTokenButton = page.getByRole("button", {
      name: /^trocar token$|^replace token$/i,
    });
    this.tokenReplacedToast = page.getByText(/^token trocado|^token replaced/i);
    this.accessLostTitle = page.getByText(
      /o pingo perdeu o acesso à meta|pingo lost its access to meta/i,
    );
    this.instagramAccessLostTitle = page.getByText(
      /o pingo perdeu o acesso ao instagram|pingo lost access to instagram/i,
    );

    this.qrModal = page.getByTestId("app-modal");
    this.qrGatewayDisabledTitle = page.getByText(
      /conexão indisponível neste ambiente|connection unavailable in this environment/i,
    );
    this.qrErrorText = page.getByText(
      /não foi possível iniciar a conexão|couldn't start the connection/i,
    );
    this.qrRetryButton = page.getByRole("button", {
      name: /tentar de novo|try again/i,
    });

    this.saveButton = page
      .getByTestId("device-webhooks")
      .getByTestId("save-button");
    this.webhooksSavedToast = page.getByText(/webhooks salvos|webhooks saved/i);
    this.webhookInvalidUrlError = page.getByText(
      /use uma url http\(s\) válida|use a valid http\(s\) url/i,
    );

    this.waitingSection = page.getByTestId("waiting-chats");
    this.waitingUrlInput = this.waitingSection.getByLabel(
      /^url do aviso$|^notification url$/i,
    );
    this.waitingMaxChatsInput = this.waitingSection.getByLabel(
      /^limite de conversas$|^chat limit$/i,
    );
    this.waitingSaveButton = this.waitingSection.getByTestId("save-button");
    this.waitingSavedToast = page.getByText(/aviso salvo|notification saved/i);

    this.confirmDialog = page.getByRole("alertdialog");
    this.confirmDeleteButton = this.confirmDialog.getByRole("button", {
      name: /^excluir$|^delete$/i,
    });
    this.confirmCancelButton = this.confirmDialog.getByRole("button", {
      name: /^cancelar$|^cancel$/i,
    });
  }

  async goto(id: string): Promise<void> {
    await this.page.goto(`/devices/${id}`);
  }

  webhookInput(field: WebhookField): Locator {
    return this.page.getByLabel(WEBHOOK_FIELD_LABELS[field]);
  }

  async fillWebhookUrl(field: WebhookField, value: string): Promise<void> {
    await this.webhookInput(field).fill(value);
  }

  async clickConnect(): Promise<void> {
    await this.connectButton.click();
  }

  async clickDelete(): Promise<void> {
    await this.deleteButton.click();
  }

  async confirmDelete(): Promise<void> {
    await this.confirmDeleteButton.click();
  }

  async cancelDelete(): Promise<void> {
    await this.confirmCancelButton.click();
  }
}
