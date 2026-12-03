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
/** The event names, in the order of the screen. */
const eventLabels = () =>
  within(screen.getByRole("list"))
    .getAllByRole("listitem")
    .map((row) => row.querySelector("label")!.textContent);
const row = (hook: string) =>
  within(
    document.querySelector<HTMLElement>(`[data-cy="webhook-row-${hook}"]`)!,
  );
const addButton = (event: string) =>
  screen.getByRole("button", { name: `Adicionar URL · ${event}` });
const openMenu = (event: string) =>
  userEvent.click(screen.getByRole("button", { name: `Ações de ${event}` }));
const pick = async (item: string) =>
  userEvent.click(await screen.findByRole("menuitem", { name: item }));
const click = (name: string) =>
  userEvent.click(screen.getByRole("button", { name }));
const INVALID =
  "Use uma URL https válida, na porta padrão ou em uma a partir de 1024.";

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
    "lists only the events of a $type under Eventos, each to add a URL",
    (device, events) => {
      render(device);
      expect(
        screen.getByRole("heading", { name: "Eventos" }),
      ).toBeInTheDocument();
      expect(eventLabels()).toEqual(events);
      for (const event of events) expect(addButton(event)).toBeInTheDocument();
      expect(screen.queryByRole("textbox")).toBeNull();
    },
  );

  it("shows each event's hint", () => {
    render(whatsapp());
    expect(
      row("onConnect").getByText("O número entrou no ar"),
    ).toBeInTheDocument();
    expect(
      row("onMessageStatus").getByText("Entregue, lida, falhou"),
    ).toBeInTheDocument();
  });

  it("a saved URL shows without its scheme, with a menu instead of Adicionar URL", async () => {
    render(whatsapp({ onSend: URL }));
    expect(row("onSend").getByText("hooks.example.com/pingo")).toHaveAttribute(
      "title",
      URL,
    );
    expect(
      screen.queryByRole("button", {
        name: "Adicionar URL · Ao enviar mensagem",
      }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Ações de Ao conectar" }),
    ).toBeNull();

    await openMenu("Ao enviar mensagem");
    for (const item of ["Editar URL", "Testar", "Remover URL"]) {
      expect(
        await screen.findByRole("menuitem", { name: item }),
      ).toBeInTheDocument();
    }
  });

  it("adds a URL on its own row: only that event, trimmed", async () => {
    devices.updateWebhooks.mockResolvedValue(whatsapp());
    render(whatsapp({ onSend: URL }));
    await userEvent.click(addButton("Ao receber mensagem"));
    const field = screen.getByLabelText("Ao receber mensagem");
    expect(field).toHaveValue("");
    expect(
      row("onReceive").getByRole("button", { name: "Salvar" }),
    ).toBeDisabled();

    await userEvent.type(field, ` ${URL}/in `);
    await userEvent.click(
      row("onReceive").getByRole("button", { name: "Salvar" }),
    );

    await waitFor(() =>
      expect(devices.updateWebhooks).toHaveBeenCalledWith("d1", {
        onReceive: `${URL}/in`,
      }),
    );
    expect(devices.updateWebhooks).toHaveBeenCalledTimes(1);
    expect(showSuccess).toHaveBeenCalledWith("URL salva.");
    await waitFor(() =>
      expect(screen.queryByLabelText("Ao receber mensagem")).toBeNull(),
    );
  });

  it("edits a saved URL starting from it", async () => {
    devices.updateWebhooks.mockResolvedValue(whatsapp());
    render(whatsapp({ onConnect: URL }));
    await openMenu("Ao conectar");
    await pick("Editar URL");

    const field = await screen.findByLabelText("Ao conectar");
    expect(field).toHaveValue(URL);
    await userEvent.clear(field);
    await userEvent.type(field, `${URL}/v2`);
    await click("Salvar");

    await waitFor(() =>
      expect(devices.updateWebhooks).toHaveBeenCalledWith("d1", {
        onConnect: `${URL}/v2`,
      }),
    );
  });

  it("Cancelar closes the field and saves nothing", async () => {
    render(whatsapp());
    await userEvent.click(addButton("Ao conectar"));
    await userEvent.type(screen.getByLabelText("Ao conectar"), URL);
    await click("Cancelar");

    expect(screen.queryByLabelText("Ao conectar")).toBeNull();
    expect(addButton("Ao conectar")).toBeInTheDocument();
    expect(devices.updateWebhooks).not.toHaveBeenCalled();
  });

  it("removes a saved URL by sending only that event as null", async () => {
    devices.updateWebhooks.mockResolvedValue(whatsapp());
    render(whatsapp({ onDisconnect: URL, onSend: URL }));
    await openMenu("Ao desconectar");
    await pick("Remover URL");

    await waitFor(() =>
      expect(devices.updateWebhooks).toHaveBeenCalledWith("d1", {
        onDisconnect: null,
      }),
    );
    expect(showSuccess).toHaveBeenCalledWith("URL removida.");
  });

  it.each(["http://hooks.example.com", "hooks.example.com", "https://"])(
    "refuses %j: only https",
    async (value) => {
      render(whatsapp());
      await userEvent.click(addButton("Ao conectar"));
      await userEvent.type(screen.getByLabelText("Ao conectar"), value);
      await click("Salvar");
      expect(await screen.findByText(INVALID)).toBeInTheDocument();
      expect(devices.updateWebhooks).not.toHaveBeenCalled();

      // Typing again clears the error.
      await userEvent.type(screen.getByLabelText("Ao conectar"), "x");
      expect(screen.queryByText(INVALID)).toBeNull();
    },
  );

  describe("Testar", () => {
    it("tests the saved URL of that event", async () => {
      devices.testWebhook.mockResolvedValue({
        delivered: true,
        statusCode: 200,
        error: null,
        latencyMs: 182,
      });
      render(whatsapp({ onConnect: URL }));

      await openMenu("Ao conectar");
      await pick("Testar");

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
      [
        null,
        "network_error",
        "Teste falhou · Status da mensagem · destino inacessível",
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

        await openMenu("Status da mensagem");
        await pick("Testar");

        await waitFor(() =>
          expect(showError).toHaveBeenCalledWith(null, message),
        );
        expect(showSuccess).not.toHaveBeenCalled();
      },
    );
  });

  it("keeps the signature of who receives the messages at the bottom", () => {
    render(whatsapp());
    expect(
      screen.getByRole("button", {
        name: "Configurar · Segredo do destino das mensagens",
      }),
    ).toBeInTheDocument();
  });
});
