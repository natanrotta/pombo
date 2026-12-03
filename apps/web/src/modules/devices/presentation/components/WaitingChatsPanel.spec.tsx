import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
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

const { WaitingChatsPanel } = await import("./WaitingChatsPanel");

const URL = "https://openbot.run/hook";
const { webhooks: NO_WEBHOOKS } = makeWhatsAppDevice();
const whatsapp = (webhooks: Partial<Device["webhooks"]> = {}) =>
  makeWhatsAppDevice({ webhooks: { ...NO_WEBHOOKS, ...webhooks } });
const render = (device: Device = whatsapp()) =>
  renderWithProviders(<WaitingChatsPanel device={device} />);
// No pause between keystrokes: a test types a few dozen, and a pause each
// (a timer inside `act`) can outlast the test's time on a loaded run.
let user: UserEvent;
const panel = () =>
  within(document.querySelector<HTMLElement>('[data-cy="waiting-chats"]')!);
/** Replaces what the field holds, as a person selecting it all would. */
const change = async (label: string, value: string) => {
  const field = screen.getByLabelText(label);
  await user.tripleClick(field);
  await user.keyboard(value || "{Backspace}");
};
const save = () => user.click(screen.getByRole("button", { name: "Salvar" }));
const toggle = () =>
  screen.getByRole("checkbox", { name: "Ligar o webhook programável" });
const turnOn = () => user.click(toggle());
const INVALID =
  "Use uma URL https válida, na porta padrão ou em uma a partir de 1024.";

beforeEach(() => {
  vi.resetAllMocks();
  user = userEvent.setup({ delay: null });
  // The device as the API answers after a save.
  devices.updateWebhooks.mockImplementation(
    async (
      _id: string,
      {
        onWaiting = null,
        waiting,
      }: Partial<Pick<Device, "waiting">> & {
        onWaiting?: string | null;
      },
    ) => ({ ...whatsapp({ onWaiting }), ...(waiting && { waiting }) }),
  );
});

describe("WaitingChatsPanel", () => {
  it("is the programmable webhook, off and closed with no URL", () => {
    render();
    expect(panel().getByText("Webhook programável")).toBeInTheDocument();
    expect(
      panel().getByText("Conversas esperando resposta"),
    ).toBeInTheDocument();
    expect(toggle()).not.toBeChecked();
    expect(
      document.querySelector('[data-cy="waiting-toggle"]'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("URL do webhook")).toBeNull();
    expect(screen.queryByLabelText("Ao juntar")).toBeNull();
    expect(screen.queryByRole("button", { name: "Salvar" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Configurar/ })).toBeNull();
  });

  it("turning it on opens the rules on the defaults: 10 chats, 15 minutes and 15 messages", async () => {
    render();
    await turnOn();
    expect(toggle()).toBeChecked();
    expect(screen.getByLabelText("URL do webhook")).toHaveValue("");
    expect(screen.getByLabelText("Ao juntar")).toHaveValue("10");
    expect(screen.getByLabelText("ou depois de")).toHaveValue("15");
    expect(screen.getByLabelText("enviando até")).toHaveValue("15");
    expect(
      screen.getByText("conversas com mensagens novas"),
    ).toBeInTheDocument();
    // Something to save, but not without a URL.
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
    expect(devices.updateWebhooks).not.toHaveBeenCalled();
  });

  it("turning it back off before saving closes it and saves nothing", async () => {
    render();
    await turnOn();
    await change("URL do webhook", URL);
    await user.click(toggle());

    expect(toggle()).not.toBeChecked();
    expect(screen.queryByLabelText("URL do webhook")).toBeNull();
    expect(screen.queryByRole("button", { name: "Salvar" })).toBeNull();
    expect(devices.updateWebhooks).not.toHaveBeenCalled();

    // Opening again starts over.
    await turnOn();
    expect(screen.getByLabelText("URL do webhook")).toHaveValue("");
  });

  it("saves the URL and the three limits, and nothing of the other webhooks", async () => {
    render(whatsapp({ onReceive: "https://other.example.com" }));
    await turnOn();
    await change("URL do webhook", ` ${URL} `);
    await change("Ao juntar", "100");
    await change("ou depois de", "120");
    await change("enviando até", "50");
    await save();

    await waitFor(() =>
      expect(devices.updateWebhooks).toHaveBeenCalledWith("d1", {
        onWaiting: URL,
        waiting: { maxChats: 100, maxWaitMinutes: 120, messagesPerChat: 50 },
      }),
    );
    expect(showSuccess).toHaveBeenCalledWith("Aviso de conversas salvo.");
  });

  it("a saved one is on and open, with Salvar only once something changes", async () => {
    render(whatsapp({ onWaiting: URL }));
    expect(toggle()).toBeChecked();
    expect(screen.getByLabelText("URL do webhook")).toHaveValue(URL);
    expect(screen.queryByRole("button", { name: "Salvar" })).toBeNull();

    await change("Ao juntar", "20");
    expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled();
  });

  it("turning a saved one off saves it off at once", async () => {
    const { rerender } = render(whatsapp({ onWaiting: URL }));
    await user.click(toggle());

    await waitFor(() =>
      expect(devices.updateWebhooks).toHaveBeenCalledWith("d1", {
        onWaiting: null,
      }),
    );
    expect(showSuccess).toHaveBeenCalledWith("Aviso desligado.");

    // The device the query hands back, with no URL: closed again.
    rerender(<WaitingChatsPanel device={whatsapp()} />);
    expect(toggle()).not.toBeChecked();
    expect(screen.queryByLabelText("URL do webhook")).toBeNull();
  });

  it.each([
    ["Ao juntar", "101", "Use um número de 1 a 100.", "100"],
    ["ou depois de", "121", "Use um número de 1 a 120.", "120"],
    ["enviando até", "51", "Use um número de 1 a 50.", "50"],
    ["Ao juntar", "0", "Use um número de 1 a 100.", "1"],
  ])(
    "keeps %s inside its limits (%s)",
    async (label, value, message, clamped) => {
      render(whatsapp({ onWaiting: URL }));
      await change(label, value);
      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(devices.updateWebhooks).not.toHaveBeenCalled();

      // Leaving the field brings the number back to the nearest limit.
      await user.tab();
      await waitFor(() =>
        expect(screen.getByLabelText(label)).toHaveValue(clamped),
      );
      expect(screen.queryByText(message)).toBeNull();
    },
  );

  it("does not save a URL that is not https", async () => {
    render();
    await turnOn();
    await change("URL do webhook", "http://openbot.run/hook");
    expect(await screen.findByText(INVALID)).toBeInTheDocument();
    await save();
    expect(devices.updateWebhooks).not.toHaveBeenCalled();
  });

  it("folds how it works: once per message, and the MCP tool to call", async () => {
    render();
    await turnOn();
    const how = screen.getByRole("button", { name: "Como funciona" });
    expect(how).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByRole("region", { name: "Regras do aviso" }),
    ).toBeNull();

    await user.click(how);
    expect(how).toHaveAttribute("aria-expanded", "true");
    const rules = within(
      screen.getByRole("region", { name: "Regras do aviso" }),
    );
    expect(rules.getByText(/avisa só uma vez/)).toBeInTheDocument();
    expect(rules.getByText("whatsapp_waiting_chats")).toBeInTheDocument();
    expect(rules.getByText(/conversas e os grupos/)).toBeInTheDocument();
    expect(rules.queryByText(/24 horas/)).toBeNull();

    await user.click(how);
    expect(
      screen.queryByRole("region", { name: "Regras do aviso" }),
    ).toBeNull();
  });

  it.each([
    [makeOfficialDevice(), /só aceita um modelo de mensagem/],
    [makeInstagramDevice(), /até a pessoa escrever de novo/],
  ])("a $type explains its 24 h window", async (device, note) => {
    render(device);
    await turnOn();
    await user.click(screen.getByRole("button", { name: "Como funciona" }));
    const rules = within(
      screen.getByRole("region", { name: "Regras do aviso" }),
    );
    expect(rules.queryByText(/grupos/)).toBeNull();
    expect(rules.getByText(note)).toBeInTheDocument();
  });

  it("warns when the other webhook can wake the same bot", () => {
    const { unmount } = render(whatsapp({ onWaiting: URL }));
    expect(screen.queryByText(/também está ligado/)).toBeNull();
    unmount();
    render(whatsapp({ onWaiting: URL, onReceive: URL }));
    expect(screen.getByText(/também está ligado/)).toBeInTheDocument();
  });

  it("tests the saved URL, and only that one", async () => {
    devices.testWebhook.mockResolvedValue({
      delivered: true,
      statusCode: 204,
      error: null,
      latencyMs: 40,
    });
    render(whatsapp({ onWaiting: URL }));
    const button = screen.getByRole("button", {
      name: "Testar Conversas esperando resposta",
    });

    await user.click(button);
    expect(devices.testWebhook).toHaveBeenCalledWith("d1", "onWaiting");
    await waitFor(() =>
      expect(showSuccess).toHaveBeenCalledWith(
        "Teste entregue · Conversas esperando resposta · HTTP 204 · 40 ms",
      ),
    );

    await change("URL do webhook", `${URL}/v2`);
    expect(button).toBeDisabled();
  });

  it("cannot test a URL not saved yet", async () => {
    render();
    await turnOn();
    await change("URL do webhook", URL);
    expect(
      screen.getByRole("button", {
        name: "Testar Conversas esperando resposta",
      }),
    ).toBeDisabled();
  });

  it("keeps its own signature in the footer, once open", async () => {
    render();
    await turnOn();
    expect(
      screen.getByRole("button", {
        name: "Configurar · Segredo do aviso de conversas",
      }),
    ).toBeInTheDocument();
  });
});
