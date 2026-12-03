import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  makeInstagramDevice,
  makeOfficialDevice,
  makeWhatsAppDevice,
} from "@/test/factories";
import { renderWithProviders } from "@/test/render";
import type { Device } from "@/modules/devices/domain/entities/Device";

const devices = vi.hoisted(() => ({
  updateWebhooks: vi.fn(),
  testWebhook: vi.fn(),
}));
vi.mock("@/core/di/repositories", () => ({ repositories: { devices } }));
vi.mock("@/shared/hooks/useUnsavedChangesGuard", () => ({
  useUnsavedChangesGuard: vi.fn(),
}));
const { showSuccess, showError } = vi.hoisted(() => ({
  showSuccess: vi.fn(),
  showError: vi.fn(),
}));
vi.mock("@/shared/hooks/useNotify", () => ({
  useNotify: () => ({
    showSuccess,
    showAutoSaved: vi.fn(),
    showError,
    showInfo: vi.fn(),
    showWarning: vi.fn(),
  }),
}));

const { WebhookUrlsPanel } = await import("./WebhookUrlsPanel");

const URL = "https://hooks.example.com/pingo";
const { webhooks: NO_WEBHOOKS } = makeWhatsAppDevice();
const whatsapp = (webhooks: Partial<Device["webhooks"]> = {}) =>
  makeWhatsAppDevice({ webhooks: { ...NO_WEBHOOKS, ...webhooks } });

const render = (device: Device) =>
  renderWithProviders(<WebhookUrlsPanel device={device} />);
/** The URL fields, in the order of the screen. */
const fieldLabels = () =>
  within(screen.getByRole("list"))
    .getAllByRole("textbox")
    .map((field) => field.closest("li")!.querySelector("label")!.textContent);
const testButton = (event: string) =>
  screen.getByRole("button", { name: `Testar ${event}` });
const save = () =>
  userEvent.click(screen.getByRole("button", { name: "Salvar" }));

beforeEach(() => {
  vi.resetAllMocks();
});

describe("WebhookUrlsPanel", () => {
  it.each([
    [
      makeWhatsAppDevice(),
      [
        "Ao conectar",
        "Ao desconectar",
        "Ao receber mensagem",
        "Ao enviar mensagem",
        "Status da mensagem",
      ],
    ],
    [
      makeOfficialDevice(),
      ["Ao receber mensagem", "Ao enviar mensagem", "Status da mensagem"],
    ],
    [
      makeInstagramDevice(),
      [
        "Ao receber mensagem",
        "Ao enviar mensagem",
        "Status da mensagem",
        "Ao receber comentário",
        "Ao ser mencionado",
      ],
    ],
  ])(
    "lists only the events of a $type, each with a Testar",
    (device, events) => {
      render(device);
      expect(fieldLabels()).toEqual(events);
      for (const event of events) expect(testButton(event)).toBeInTheDocument();
    },
  );

  it("saves every URL of the type at once, trimmed, an empty one as null", async () => {
    const device = makeOfficialDevice({
      webhooks: { ...NO_WEBHOOKS, onSend: URL },
    });
    devices.updateWebhooks.mockResolvedValue(device);
    render(device);
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();

    await userEvent.type(
      screen.getByLabelText("Ao receber mensagem"),
      ` ${URL}/in `,
    );
    await userEvent.clear(screen.getByLabelText("Ao enviar mensagem"));
    await save();

    await waitFor(() =>
      expect(devices.updateWebhooks).toHaveBeenCalledWith("o1", {
        onReceive: `${URL}/in`,
        onSend: null,
        onMessageStatus: null,
      }),
    );
    expect(devices.updateWebhooks).toHaveBeenCalledTimes(1);
    expect(showSuccess).toHaveBeenCalledWith("Webhooks salvos.");
  });

  it.each(["http://hooks.example.com", "hooks.example.com", "https://"])(
    "refuses %j: only https",
    async (value) => {
      render(whatsapp());
      await userEvent.type(screen.getByLabelText("Ao conectar"), value);
      expect(
        await screen.findByText(
          "Use uma URL https válida, na porta padrão ou em uma a partir de 1024.",
        ),
      ).toBeInTheDocument();
      await save();
      expect(devices.updateWebhooks).not.toHaveBeenCalled();
    },
  );

  describe("Testar", () => {
    it("is off while the URL is empty, invalid or not saved", async () => {
      render(whatsapp({ onSend: URL }));
      expect(testButton("Ao conectar")).toBeDisabled();
      expect(testButton("Ao enviar mensagem")).toBeEnabled();

      await userEvent.type(screen.getByLabelText("Ao conectar"), URL);
      expect(testButton("Ao conectar")).toBeDisabled();
      await userEvent.type(screen.getByLabelText("Ao enviar mensagem"), "x");
      expect(testButton("Ao enviar mensagem")).toBeDisabled();
      await userEvent.clear(screen.getByLabelText("Ao enviar mensagem"));
      await userEvent.type(screen.getByLabelText("Ao enviar mensagem"), "ftp:");
      expect(testButton("Ao enviar mensagem")).toBeDisabled();
    });

    it("says it arrived, with the status and the time", async () => {
      devices.testWebhook.mockResolvedValue({
        delivered: true,
        statusCode: 200,
        error: null,
        latencyMs: 182,
      });
      render(whatsapp({ onConnect: URL }));

      await userEvent.click(testButton("Ao conectar"));

      expect(devices.testWebhook).toHaveBeenCalledWith("d1", "onConnect");
      await waitFor(() =>
        expect(showSuccess).toHaveBeenCalledWith(
          "Teste entregue · Ao conectar · HTTP 200 · 182 ms",
        ),
      );
      expect(showError).not.toHaveBeenCalled();
    });

    it.each([
      [503, "http_error", "Teste falhou · Status da mensagem · HTTP 503"],
      [
        null,
        "timeout",
        "Teste falhou · Status da mensagem · o destino demorou demais",
      ],
      [
        null,
        "blocked_url",
        "Teste falhou · Status da mensagem · endereço não permitido",
      ],
    ] as const)(
      "says why it did not arrive (HTTP %s, %s)",
      async (statusCode, error, message) => {
        devices.testWebhook.mockResolvedValue({
          delivered: false,
          statusCode,
          error,
          latencyMs: null,
        });
        render(whatsapp({ onMessageStatus: URL }));

        await userEvent.click(testButton("Status da mensagem"));

        await waitFor(() =>
          expect(showError).toHaveBeenCalledWith(null, message),
        );
        expect(showSuccess).not.toHaveBeenCalled();
      },
    );
  });

  it("keeps the secret of who receives the messages at the bottom", () => {
    render(whatsapp());
    expect(
      screen.getByLabelText("Segredo do destino das mensagens", {
        selector: "input",
      }),
    ).toBeInTheDocument();
  });
});
