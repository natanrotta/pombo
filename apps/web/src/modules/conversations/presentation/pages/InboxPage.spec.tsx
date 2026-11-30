import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { makeChat, makeWhatsAppDevice } from "@/test/factories";
import { renderWithProviders } from "@/test/render";

const repositories = vi.hoisted(() => ({
  conversations: { listChats: vi.fn(), listMessages: vi.fn() },
  devices: { list: vi.fn() },
  messaging: { sendToChat: vi.fn(), getStatus: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({ repositories }));

const { InboxPage } = await import("./InboxPage");

const { conversations, devices, messaging } = repositories;

/** The same person, who talks to both numbers. */
const CHATS = ["sales", "support"].map((deviceId) =>
  makeChat({ id: `chat-${deviceId}`, deviceId, phone: null }),
);

const row = (device: string) =>
  screen.findByRole("button", {
    name: new RegExp(`Ana.*Dispositivo: ${device}`),
  });
/** By its label, not its role: jsdom applies the phone layout, which hides the
 *  list while a chat is open. */
const filter = async (device: string) => {
  await userEvent.click(screen.getByLabelText(/^Filtrar por dispositivo/));
  await userEvent.click(
    await screen.findByRole("menuitemradio", { name: `WhatsApp ${device}` }),
  );
};

beforeEach(() => {
  vi.resetAllMocks();
  devices.list.mockResolvedValue([
    makeWhatsAppDevice({ id: "sales", name: "Vendas" }),
    makeWhatsAppDevice({ id: "support", name: "Suporte" }),
  ]);
  conversations.listChats.mockImplementation((deviceId: string) =>
    Promise.resolve(
      CHATS.filter((chat) => !deviceId || chat.deviceId === deviceId),
    ),
  );
  conversations.listMessages.mockResolvedValue({
    messages: [],
    nextBefore: null,
    windowClosesAt: null,
    serverTime: new Date().toISOString(),
  });
  messaging.sendToChat.mockReturnValue(new Promise(() => undefined));
});

describe("InboxPage", () => {
  it("starts with every device, says which is which, and filters by one", async () => {
    renderWithProviders(<InboxPage />);
    await row("Vendas");
    await row("Suporte");

    await filter("Suporte");
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: /Dispositivo: Vendas/ }),
      ).not.toBeInTheDocument(),
    );
    await row("Suporte");
    expect(conversations.listChats.mock.lastCall?.[0]).toBe("support");
  });

  it("reads and answers from the device of the chat, whatever the filter", async () => {
    renderWithProviders(<InboxPage />);
    await userEvent.click(await row("Suporte"));
    await waitFor(() =>
      expect(conversations.listMessages.mock.lastCall?.slice(0, 2)).toEqual([
        "support",
        "chat-support",
      ]),
    );

    await userEvent.type(
      screen.getByRole("textbox", { name: "Responder" }),
      "oi{Enter}",
    );
    await waitFor(() =>
      expect(messaging.sendToChat.mock.lastCall?.[0]).toBe("support"),
    );

    // It stays open while the filter includes it, and only then.
    await filter("Suporte");
    expect(screen.getByRole("log")).toBeInTheDocument();
    await filter("Vendas");
    expect(screen.queryByRole("log")).not.toBeInTheDocument();
  });

  it("an open chat stays while only the list does not have it, and guesses nothing when it is gone", async () => {
    renderWithProviders(<InboxPage />);
    await userEvent.click(await row("Suporte"));
    expect(await screen.findByRole("log")).toBeInTheDocument();

    // A search, a filter or the size of the list.
    conversations.listChats.mockResolvedValue([CHATS[0]]);
    await userEvent.type(
      screen.getByPlaceholderText("Buscar conversa..."),
      "x",
    );
    await waitFor(() =>
      expect(conversations.listChats.mock.lastCall?.[1]).toBe("x"),
    );
    expect(screen.getByRole("log")).toBeInTheDocument();

    const reads = () =>
      conversations.listMessages.mock.calls.map(([, id]) => id as string);
    conversations.listMessages.mockRejectedValue(
      new AppError("x", ErrorCodes.CHAT_NOT_FOUND, 404),
    );
    expect(
      await screen.findByText(
        "Esta conversa não existe mais",
        {},
        { timeout: 4_900 },
      ),
    ).toBeInTheDocument();
    expect(new Set(reads())).toEqual(new Set(["chat-support"]));
  }, 10_000);
});
