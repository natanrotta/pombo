import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { makeOfficialDevice, makeWhatsAppDevice } from "@/test/factories";
import { renderWithProviders } from "@/test/render";

const devices = vi.hoisted(() => ({ updateWebhooks: vi.fn() }));
vi.mock("@/core/di/repositories", () => ({ repositories: { devices } }));
// It needs a data router, which the test one is not.
vi.mock("@/shared/hooks/useUnsavedChangesGuard", () => ({
  useUnsavedChangesGuard: vi.fn(),
}));

const { WaitingChatsSection } = await import("./WaitingChatsSection");

const URL = "https://openbot.run/hook";
const { webhooks: NO_WEBHOOKS } = makeWhatsAppDevice();
const render = (webhooks: Partial<typeof NO_WEBHOOKS> = {}) =>
  renderWithProviders(
    <WaitingChatsSection
      device={makeWhatsAppDevice({ webhooks: { ...NO_WEBHOOKS, ...webhooks } })}
    />,
  );
const change = async (label: string, value: string) => {
  const field = screen.getByLabelText(label);
  await userEvent.clear(field);
  if (value) await userEvent.type(field, value);
};
const save = () =>
  userEvent.click(screen.getByRole("button", { name: "Salvar" }));

beforeEach(() => {
  vi.resetAllMocks();
  devices.updateWebhooks.mockResolvedValue({ id: "d1" });
});

describe("WaitingChatsSection", () => {
  it("saves the URL and the limits, and nothing of the other webhooks", async () => {
    render({ onReceive: URL });
    await change("URL do aviso", ` ${URL} `);
    await change("Limite de conversas", "3");
    await save();
    await waitFor(() =>
      expect(devices.updateWebhooks).toHaveBeenLastCalledWith("d1", {
        onWaiting: URL,
        waiting: { maxChats: 3, maxWaitMinutes: 15, messagesPerChat: 15 },
      }),
    );
  });

  it("an unofficial number has groups, and no window", () => {
    render();
    expect(screen.getByText(/conversas e os grupos/)).toBeInTheDocument();
    expect(screen.queryByText(/24 horas/)).toBeNull();
  });

  it("an official number saves the same, and explains its window", async () => {
    renderWithProviders(<WaitingChatsSection device={makeOfficialDevice()} />);
    expect(screen.queryByText(/grupos/)).toBeNull();
    expect(screen.getByText(/24 horas/)).toBeInTheDocument();
    expect(
      screen.getByLabelText("Segredo do aviso de conversas"),
    ).toBeInTheDocument();

    await change("URL do aviso", URL);
    await change("Tempo máximo (minutos)", "5");
    await save();
    await waitFor(() =>
      expect(devices.updateWebhooks).toHaveBeenLastCalledWith("o1", {
        onWaiting: URL,
        waiting: { maxChats: 10, maxWaitMinutes: 5, messagesPerChat: 15 },
      }),
    );
  });

  it("an empty URL turns it off", async () => {
    render({ onWaiting: URL });
    await change("URL do aviso", "");
    await save();
    await waitFor(() =>
      expect(devices.updateWebhooks).toHaveBeenLastCalledWith(
        "d1",
        expect.objectContaining({ onWaiting: null }),
      ),
    );
  });

  it("does not save an invalid URL", async () => {
    render();
    await change("URL do aviso", "openbot.run/hook");
    await save();
    expect(
      await screen.findByText("Use uma URL http(s) válida."),
    ).toBeInTheDocument();
    expect(devices.updateWebhooks).not.toHaveBeenCalled();
  });

  it("does not save a number out of range while it is typed", async () => {
    render();
    await change("Mensagens por conversa", "51");
    expect(
      await screen.findByText("Use um número de 1 a 50."),
    ).toBeInTheDocument();
    expect(devices.updateWebhooks).not.toHaveBeenCalled();
  });

  it("warns when the other webhook can wake the same bot", () => {
    const { unmount } = render({ onWaiting: URL });
    expect(screen.queryByText(/também está ligado/)).toBeNull();
    unmount();
    render({ onWaiting: URL, onReceive: URL });
    expect(screen.getByText(/também está ligado/)).toBeInTheDocument();
  });
});
