import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

const repositories = vi.hoisted(() => ({
  conversations: { listChats: vi.fn(), listMessages: vi.fn() },
  devices: { list: vi.fn() },
  messaging: { sendToChat: vi.fn(), getStatus: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({ repositories }));

const { InboxPage } = await import("./InboxPage");

const { conversations, devices, messaging } = repositories;

/** The same person, who talks to both numbers. */
const CHATS: Chat[] = ["sales", "support"].map((deviceId) => ({
  deviceId,
  jid: "ana@lid",
  phone: null,
  name: "Ana",
  isGroup: false,
  lastMessageAt: null,
  lastInboundAt: null,
  lastMessage: null,
}));

const row = (device: string) =>
  screen.findByRole("button", {
    name: new RegExp(`Ana.*Dispositivo: ${device}`),
  });
/** By its label, not its role: jsdom applies the phone layout, which hides the
 *  list while a chat is open. */
const filter = (device: string) =>
  userEvent.selectOptions(
    screen.getByLabelText("Filtrar por dispositivo"),
    device,
  );

beforeEach(() => {
  vi.resetAllMocks();
  devices.list.mockResolvedValue([
    { id: "sales", name: "Vendas", status: "CONNECTED" },
    { id: "support", name: "Suporte", status: "CONNECTED" },
  ]);
  conversations.listChats.mockImplementation((deviceId: string) =>
    Promise.resolve(
      CHATS.filter((chat) => !deviceId || chat.deviceId === deviceId),
    ),
  );
  conversations.listMessages.mockResolvedValue({
    messages: [],
    nextBefore: null,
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
        "ana@lid",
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
});
