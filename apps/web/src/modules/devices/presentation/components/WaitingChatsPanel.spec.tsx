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
    showAutoSaved: vi.fn(),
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
  it("starts on the defaults: 10 chats, 15 minutes and 15 messages", () => {
    render();
    expect(screen.getByLabelText("Limite de conversas")).toHaveValue("10");
    expect(screen.getByLabelText("Tempo máximo (minutos)")).toHaveValue("15");
    expect(screen.getByLabelText("Mensagens por conversa")).toHaveValue("15");
  });

  it("saves the URL and the three limits, and nothing of the other webhooks", async () => {
    render(whatsapp({ onReceive: "https://other.example.com" }));
    await change("URL do aviso", ` ${URL} `);
    await change("Limite de conversas", "100");
    await change("Tempo máximo (minutos)", "120");
    await change("Mensagens por conversa", "50");
    await save();

    await waitFor(() =>
      expect(devices.updateWebhooks).toHaveBeenCalledWith("d1", {
        onWaiting: URL,
        waiting: { maxChats: 100, maxWaitMinutes: 120, messagesPerChat: 50 },
      }),
    );
    expect(showSuccess).toHaveBeenCalledWith("Aviso de conversas salvo.");
  });

  it.each([
    ["Limite de conversas", "101", "Use um número de 1 a 100.", "100"],
    ["Tempo máximo (minutos)", "121", "Use um número de 1 a 120.", "120"],
    ["Mensagens por conversa", "51", "Use um número de 1 a 50.", "50"],
    ["Limite de conversas", "0", "Use um número de 1 a 100.", "1"],
  ])(
    "keeps %s inside its limits (%s)",
    async (label, value, message, clamped) => {
      render();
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
    await change("URL do aviso", "http://openbot.run/hook");
    expect(
      await screen.findByText(
        "Use uma URL https válida, na porta padrão ou em uma a partir de 1024.",
      ),
    ).toBeInTheDocument();
    await save();
    expect(devices.updateWebhooks).not.toHaveBeenCalled();
  });

  it("is off with no URL, and an empty URL turns it off", async () => {
    render(whatsapp({ onWaiting: URL }));
    expect(panel().getByText("Ativo")).toBeInTheDocument();

    await change("URL do aviso", "");
    await save();

    await waitFor(() =>
      expect(devices.updateWebhooks).toHaveBeenCalledWith(
        "d1",
        expect.objectContaining({ onWaiting: null }),
      ),
    );
    expect(showSuccess).toHaveBeenCalledWith("Aviso desligado.");
  });

  it("shows the rules: once per message, and the MCP tool to call", () => {
    render();
    const rules = within(
      screen.getByRole("region", { name: "Regras do aviso" }),
    );
    expect(rules.getByText(/avisa só uma vez/)).toBeInTheDocument();
    expect(rules.getByText("whatsapp_waiting_chats")).toBeInTheDocument();
    expect(rules.queryByText(/24 horas/)).toBeNull();
  });

  it("an unofficial number has groups, and no window", () => {
    render();
    expect(screen.getByText(/conversas e os grupos/)).toBeInTheDocument();
  });

  it.each([
    [makeOfficialDevice(), /só aceita um modelo de mensagem/],
    [makeInstagramDevice(), /até a pessoa escrever de novo/],
  ])("a $type explains its 24 h window", (device, note) => {
    render(device);
    expect(screen.queryByText(/grupos/)).toBeNull();
    expect(screen.getByText(note)).toBeInTheDocument();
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
    await waitFor(() => expect(showSuccess).toHaveBeenCalled());

    await change("URL do aviso", `${URL}/v2`);
    expect(button).toBeDisabled();
  });

  it("keeps its own secret at the bottom", () => {
    render();
    expect(
      screen.getByLabelText("Segredo do aviso de conversas", {
        selector: "input",
      }),
    ).toBeInTheDocument();
  });
});
