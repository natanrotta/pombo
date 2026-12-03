import { dayOf } from "@/modules/conversations/presentation/utils/inboxPeriod";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { VirtuosoMockContext } from "react-virtuoso";
import { Route, Routes, useLocation } from "react-router-dom";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import {
  makeChat,
  makeInstagramDevice,
  makeMessage,
  makeWhatsAppDevice,
} from "@/test/factories";
import { renderWithProviders } from "@/test/render";
import type {
  Chat,
  InboxFilter,
} from "@/modules/conversations/domain/entities/Conversation";

const repositories = vi.hoisted(() => ({
  conversations: {
    listInbox: vi.fn(),
    findInboxChats: vi.fn(),
    listMessages: vi.fn(),
    startChat: vi.fn(),
  },
  devices: { list: vi.fn() },
  messaging: { send: vi.fn(), getSent: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({ repositories }));

const { InboxPage } = await import("./InboxPage");

const { conversations, devices, messaging } = repositories;

/** The same person, who talks to both numbers. */
const CHATS = ["sales", "support"].map((deviceId, index) =>
  makeChat({
    id: `chat-${deviceId}`,
    deviceId,
    phone: null,
    lastMessageAt: new Date(Date.UTC(2026, 0, 1, 12, 10 - index)).toISOString(),
  }),
);

const matches = (filter: InboxFilter) => (chat: Chat) =>
  (filter.deviceIds.length === 0 || filter.deviceIds.includes(chat.deviceId)) &&
  (filter.channel === null || filter.channel === chat.type) &&
  (filter.tab === "all" || filter.tab === "waiting"
    ? !filter.search || chat.name?.includes(filter.search)
    : false);

let lastLocation = "";
function Location() {
  const location = useLocation();
  lastLocation = location.search;
  return null;
}

const renderInbox = (url = "/inbox") =>
  renderWithProviders(
    <VirtuosoMockContext.Provider
      value={{ viewportHeight: 600, itemHeight: 60 }}
    >
      <Routes>
        <Route
          path="/inbox"
          element={
            <>
              <InboxPage />
              <Location />
            </>
          }
        />
      </Routes>
    </VirtuosoMockContext.Provider>,
    { initialEntries: [url] },
  );

const row = (device: string) =>
  screen.findByRole("option", { name: new RegExp(`· ${device} Ana`) });
const lastFilter = (): InboxFilter =>
  conversations.listInbox.mock.lastCall?.[0] as InboxFilter;
const thread = () => screen.findByRole("log");

beforeEach(() => {
  vi.resetAllMocks();
  lastLocation = "";
  devices.list.mockResolvedValue([
    makeWhatsAppDevice({ id: "sales", name: "Vendas" }),
    makeWhatsAppDevice({ id: "support", name: "Suporte" }),
    makeInstagramDevice({ id: "insta", name: "Loja" }),
  ]);
  conversations.listInbox.mockImplementation((filter: InboxFilter) =>
    Promise.resolve({
      chats: CHATS.filter(matches(filter)),
      nextCursor: null,
      serverTime: new Date().toISOString(),
    }),
  );
  conversations.findInboxChats.mockImplementation(
    (_filter: InboxFilter, ids: string[]) =>
      Promise.resolve(CHATS.filter(({ id }) => ids.includes(id))),
  );
  // One message, so the conversation shows its log.
  conversations.listMessages.mockResolvedValue({
    messages: [makeMessage({ id: "m1", content: { text: "Olá" } })],
    nextBefore: null,
    windowClosesAt: null,
    serverTime: new Date().toISOString(),
  });
  messaging.send.mockReturnValue(new Promise(() => undefined));
});

describe("InboxPage", () => {
  it("starts with every chat of every device, each with its channel and device", async () => {
    renderInbox();
    expect(
      await screen.findByRole("heading", { level: 1, name: "Conversas" }),
    ).toBeInTheDocument();
    await row("Vendas");
    await row("Suporte");
    expect(lastFilter()).toEqual({
      tab: "all",
      channel: null,
      deviceIds: [],
      search: "",
      from: null,
      to: null,
    });
  });

  it("has the tabs of the inbox, in order, and asks the API for the chosen one", async () => {
    renderInbox();
    const tabs = await screen.findByRole("tablist", { name: "Mostrar" });
    expect(
      within(tabs)
        .getAllByRole("tab")
        .map((tab) => tab.textContent),
    ).toEqual(["Todas", "Não lidas", "Aguardando", "Grupos"]);

    await userEvent.click(within(tabs).getByRole("tab", { name: "Não lidas" }));
    await waitFor(() => expect(lastFilter().tab).toBe("unread"));
    expect(
      await screen.findByText("Nenhuma conversa com esses filtros."),
    ).toBeInTheDocument();
  });

  it("filters by the device of the link, shown as a tag that removes it", async () => {
    renderInbox("/inbox?device=support");
    await row("Suporte");
    expect(lastFilter().deviceIds).toEqual(["support"]);
    expect(
      screen.queryByRole("option", { name: /· Vendas/ }),
    ).not.toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("button", { name: "Remover Suporte" }),
    );
    await row("Vendas");
    expect(lastFilter().deviceIds).toEqual([]);
    expect(lastLocation).toBe("");
  });

  it("filters by channel and device from the menu, and says that a filter is on", async () => {
    renderInbox();
    await row("Vendas");
    await userEvent.click(screen.getByRole("button", { name: "Filtros" }));
    await userEvent.click(
      await screen.findByRole("menuitemradio", { name: "Instagram" }),
    );
    await waitFor(() => expect(lastFilter().channel).toBe("INSTAGRAM"));
    await userEvent.click(
      await screen.findByRole("menuitemcheckbox", { name: "Vendas" }),
    );
    await waitFor(() => expect(lastFilter().deviceIds).toEqual(["sales"]));
    expect(lastLocation).toBe("?device=sales");

    expect(
      screen.getByRole("button", { name: "Remover Instagram" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Filtros \(com filtro ativo\)/ }),
    ).toBeInTheDocument();
  });

  it("filters by a range of days picked on the menu's calendar, in the URL, shown as a tag that removes it", async () => {
    renderInbox();
    await row("Vendas");
    await userEvent.click(screen.getByRole("button", { name: "Filtros" }));
    const calendar = await waitFor(() => {
      const found = document.querySelector<HTMLElement>(
        '[data-cy="inbox-period-calendar"]',
      );
      if (!found) throw new Error("no calendar");
      return found;
    });
    // No shortcuts: the period is only the calendar.
    expect(
      screen.queryByRole("menuitemradio", { name: "Últimos 7 dias" }),
    ).not.toBeInTheDocument();
    const dayCell = (day: number) =>
      within(calendar)
        .getAllByText(String(day))
        .find((cell) => !cell.closest("[data-outside-range]")) as HTMLElement;
    const today = new Date();
    const month = dayOf(today).slice(0, 8);
    await userEvent.click(dayCell(1));
    await userEvent.click(dayCell(today.getDate()));
    const last = dayOf(today);
    await waitFor(() =>
      expect(lastLocation).toBe(`?period=custom&from=${month}01&to=${last}`),
    );
    await waitFor(() =>
      expect(lastFilter().from).toBe(
        new Date(today.getFullYear(), today.getMonth(), 1).toISOString(),
      ),
    );
    expect(lastFilter().to).not.toBeNull();

    await userEvent.click(
      screen.getByRole("button", { name: /^Remover .+ – .+/ }),
    );
    await waitFor(() => expect(lastFilter().from).toBeNull());
    expect(lastLocation).toBe("");
  });

  it("takes the days of a custom period from the link, shown on the menu's calendar", async () => {
    renderInbox("/inbox?period=custom&from=2026-11-01&to=2026-11-15");
    await row("Vendas");
    expect(lastFilter().from).toBe(new Date(2026, 10, 1).toISOString());
    expect(lastFilter().to).toBe(
      new Date(new Date(2026, 10, 16).getTime() - 1).toISOString(),
    );
    await userEvent.click(screen.getByRole("button", { name: /^Filtros/ }));
    expect(
      (await screen.findAllByText("novembro de 2026")).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByRole("button", { name: /^Remover .+ – .+/ }),
    ).toBeInTheDocument();
  });

  it("clears every filter from an empty list", async () => {
    renderInbox("/inbox?device=support");
    await row("Suporte");
    await userEvent.type(
      screen.getByRole("textbox", { name: "Buscar conversa" }),
      "zz",
    );
    await userEvent.click(
      await screen.findByRole(
        "button",
        { name: "Limpar filtros" },
        { timeout: 2_000 },
      ),
    );
    await row("Vendas");
    expect(lastFilter()).toEqual({
      tab: "all",
      channel: null,
      deviceIds: [],
      search: "",
      from: null,
      to: null,
    });
    expect(
      screen.getByRole("textbox", { name: "Buscar conversa" }),
    ).toHaveValue("");
  });

  it("opens a chat from the list, in the URL, and answers from the device of the chat", async () => {
    renderInbox("/inbox?device=support");
    await userEvent.click(await row("Suporte"));
    expect(lastLocation).toBe("?device=support&chat=chat-support");
    await thread();
    await waitFor(() =>
      expect(conversations.listMessages.mock.lastCall?.slice(0, 2)).toEqual([
        "support",
        "chat-support",
      ]),
    );

    // Retargeted on purpose (E23): the composer is "Mensagem", and every
    // channel sends through the unified route.
    await userEvent.type(
      screen.getByRole("textbox", { name: "Mensagem" }),
      "oi{Enter}",
    );
    await waitFor(() =>
      expect(messaging.send.mock.lastCall?.slice(0, 2)).toEqual([
        "support",
        {
          to: { chatId: "chat-support" },
          message: { type: "text", text: "oi" },
        },
      ]),
    );
  });

  it("opens the chat of a link, even one the list does not have", async () => {
    renderInbox("/inbox?device=sales&chat=chat-support");
    await row("Vendas");
    await thread();
    expect(conversations.findInboxChats).toHaveBeenCalledWith(
      {
        tab: "all",
        channel: null,
        deviceIds: [],
        search: "",
        from: null,
        to: null,
      },
      ["chat-support"],
      expect.any(AbortSignal),
    );
    expect(conversations.listMessages.mock.lastCall?.slice(0, 2)).toEqual([
      "support",
      "chat-support",
    ]);
  });

  it("an open chat stays while only the list does not have it, and guesses nothing when it is gone", async () => {
    renderInbox();
    await userEvent.click(await row("Suporte"));
    await thread();

    // A search that leaves it out of the list. By its label, not its role:
    // jsdom applies the phone layout, which hides the list while a chat is open.
    await userEvent.type(screen.getByLabelText("Buscar conversa"), "x");
    await waitFor(() => expect(lastFilter().search).toBe("x"));
    expect(screen.getByRole("log")).toBeInTheDocument();

    const reads = () =>
      conversations.listMessages.mock.calls.map(([, id]) => id as string);
    conversations.listMessages.mockRejectedValue(
      new AppError("x", ErrorCodes.CHAT_NOT_FOUND, 404),
    );
    // Retargeted on purpose (E23): the conversation is not polled any more;
    // coming back to the page reads it again.
    window.dispatchEvent(new Event("focus"));
    expect(
      await screen.findByText(
        "Esta conversa não existe mais",
        {},
        { timeout: 4_900 },
      ),
    ).toBeInTheDocument();
    expect(new Set(reads())).toEqual(new Set(["chat-support"]));
  }, 10_000);

  it("starts a conversation by number and opens it", async () => {
    // Nothing was said yet: no list has it, only a read by its id finds it.
    const started = makeChat({
      id: "chat-new",
      deviceId: "sales",
      name: "Bia",
      lastMessage: null,
      lastMessageAt: null,
    });
    conversations.startChat.mockResolvedValue(started);
    conversations.findInboxChats.mockResolvedValue([started]);
    conversations.listMessages.mockResolvedValue({
      messages: [],
      nextBefore: null,
      windowClosesAt: null,
      serverTime: new Date().toISOString(),
    });
    renderInbox();
    await row("Vendas");

    await userEvent.click(
      screen.getByRole("button", { name: "Nova conversa" }),
    );
    const modal = await screen.findByRole("dialog");
    await userEvent.type(
      within(modal).getByRole("textbox", { name: "Número" }),
      "48999999999",
    );
    await userEvent.click(
      within(modal).getByRole("button", { name: "Abrir conversa" }),
    );

    await waitFor(() =>
      expect(conversations.startChat).toHaveBeenCalledWith(
        "sales",
        "5548999999999",
      ),
    );
    await waitFor(() => expect(lastLocation).toContain("chat=chat-new"));
    // The conversation opens, empty, ready for the first message.
    expect(
      await screen.findByRole("textbox", { name: /mensagem/i }),
    ).toBeInTheDocument();
    expect(conversations.listMessages.mock.calls[0]?.slice(0, 2)).toEqual([
      "sales",
      "chat-new",
    ]);
    expect(
      screen.queryByRole("option", { name: /Bia/ }),
    ).not.toBeInTheDocument();
  });

  it("sends to the devices page when there is none", async () => {
    devices.list.mockResolvedValue([]);
    renderInbox();
    expect(
      await screen.findByRole("button", { name: "Ir para dispositivos" }),
    ).toBeInTheDocument();
    expect(conversations.listInbox).not.toHaveBeenCalled();
  });
});
