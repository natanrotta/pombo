import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { makeChat, makeMessage, makeWhatsAppDevice } from "@/test/factories";
import { renderWithProviders } from "@/test/render";
import type { ChatMessage } from "@/modules/conversations/domain/entities/Conversation";
import type { DeviceStatus } from "@/modules/devices";

const repositories = vi.hoisted(() => ({
  conversations: {
    listMessages: vi.fn(),
    markRead: vi.fn(),
    downloadMedia: vi.fn(),
  },
  messaging: { sendToChat: vi.fn(), getStatus: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({ repositories }));

const { ChatThread } = await import("./ChatThread");

const { conversations, messaging } = repositories;

const chat = makeChat();
const message = makeMessage;

const page = (messages: ChatMessage[], nextBefore: string | null = null) => ({
  messages,
  nextBefore,
  windowClosesAt: null,
  serverTime: new Date().toISOString(),
});
const showMessages = (...messages: ChatMessage[]) =>
  conversations.listMessages.mockResolvedValue(page(messages));
const render = (deviceStatus: DeviceStatus = "CONNECTED") =>
  renderWithProviders(
    <ChatThread
      device={makeWhatsAppDevice({ status: deviceStatus })}
      chat={chat}
      chatUpdatedAt={0}
      onBack={() => undefined}
    />,
  );
const reply = (text: string) =>
  userEvent.type(screen.getByRole("textbox", { name: "Responder" }), text);

beforeEach(() => {
  vi.resetAllMocks();
  showMessages(message({}));
  messaging.sendToChat.mockResolvedValue({
    messageId: "o1",
    status: "PENDING",
  });
  messaging.getStatus.mockResolvedValue({
    messageId: "o1",
    status: "PENDING",
    failureReason: null,
  });
});

describe("ChatThread", () => {
  it("shows what people wrote as text, never as markup", async () => {
    showMessages(message({ content: { text: "<img src=x onerror=a()>" } }));
    const { container } = render();
    expect(
      await screen.findByText("<img src=x onerror=a()>"),
    ).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  });

  it("reads by the id of the chat, and marks as read by its jid", async () => {
    conversations.markRead.mockResolvedValue({ read: 1 });
    render();
    await screen.findByText("oi");
    expect(conversations.listMessages.mock.lastCall?.slice(0, 2)).toEqual([
      "d1",
      "c1",
    ]);
    await userEvent.click(
      screen.getByRole("button", { name: "Marcar como lida" }),
    );
    expect(conversations.markRead).toHaveBeenCalledWith(chat);
  });

  it("says which device the conversation belongs to", async () => {
    render();
    expect(await screen.findByText("Vendas")).toBeInTheDocument();
  });

  describe("older messages", () => {
    let scrollToTop: () => void;

    beforeEach(() => {
      scrollToTop = () => undefined;
      vi.stubGlobal(
        "IntersectionObserver",
        class {
          constructor(callback: (entries: unknown[]) => void) {
            scrollToTop = () => act(() => callback([{ isIntersecting: true }]));
          }
          observe() {}
          disconnect() {
            scrollToTop = () => undefined;
          }
        },
      );
      conversations.listMessages.mockImplementation(
        (_device: string, _chat: string, before: string | null) =>
          Promise.resolve(
            before === null
              ? page([message({})], "p1")
              : page(
                  [
                    message({
                      id: before,
                      content: { text: `antes de ${before}` },
                      sentAt: "2025-12-31T12:00:00Z",
                    }),
                  ],
                  before === "p1" ? "p2" : null,
                ),
          ),
      );
    });
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    const positions = () =>
      conversations.listMessages.mock.calls.map((call) => call[2] as unknown);

    it("opens with one page, and scrolling up adds one at a time until the end", async () => {
      render();
      await screen.findByText("oi");
      expect(positions()).toEqual([null]);

      scrollToTop();
      await screen.findByText("antes de p1");
      expect(positions()).toEqual([null, "p1"]);
      expect(screen.getByText("oi")).toBeInTheDocument();

      scrollToTop();
      await screen.findByText("antes de p2");
      expect(
        screen.queryByRole("button", { name: "Carregar mensagens anteriores" }),
      ).not.toBeInTheDocument();
      scrollToTop();
      expect(positions()).toEqual([null, "p1", "p2"]);
    });

    it("after an error it waits for the button", async () => {
      render();
      await screen.findByText("oi");
      conversations.listMessages.mockRejectedValueOnce(new Error("offline"));
      scrollToTop();
      await waitFor(() => expect(positions()).toEqual([null, "p1"]));
      const button = await screen.findByRole("button", {
        name: "Carregar mensagens anteriores",
      });
      await waitFor(() => expect(button).toBeEnabled());
      scrollToTop();
      expect(positions()).toEqual([null, "p1"]);

      await userEvent.click(button);
      expect(await screen.findByText("antes de p1")).toBeInTheDocument();
    });
  });

  it("says when a message cannot be read", async () => {
    showMessages(message({ content: null }));
    render();
    expect(
      await screen.findByText("Não foi possível ler esta mensagem."),
    ).toBeInTheDocument();
  });

  it("does not fetch a file before it is asked for", async () => {
    showMessages(
      message({
        type: "document",
        content: {
          media: { fileName: "conta.pdf", mimeType: "application/pdf" },
        },
      }),
    );
    render();
    await screen.findByRole("button", { name: "conta.pdf" });
    expect(conversations.downloadMedia).not.toHaveBeenCalled();
  });

  it("sends with Enter to this chat, and breaks the line with Shift+Enter", async () => {
    render();
    await screen.findByText("oi");
    await reply("linha 1{Shift>}{Enter}{/Shift}linha 2{Enter}");

    await waitFor(() =>
      expect(messaging.sendToChat).toHaveBeenCalledWith(
        "d1",
        { chatJid: "ana@lid", text: "linha 1\nlinha 2" },
        expect.any(String),
      ),
    );
    expect(messaging.sendToChat).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByRole("img", { name: "Pendente" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("does not send while a keyboard is still composing a word", async () => {
    render();
    await screen.findByText("oi");
    await reply("か");
    fireEvent.keyDown(screen.getByRole("textbox"), {
      key: "Enter",
      isComposing: true,
    });
    expect(messaging.sendToChat).not.toHaveBeenCalled();
  });

  it("replaces the pending reply with the stored message once it is sent", async () => {
    render();
    await screen.findByText("oi");
    messaging.getStatus.mockResolvedValue({
      messageId: "o1",
      status: "SERVER_ACK",
      failureReason: null,
    });
    showMessages(
      message({ id: "m2", fromMe: true, content: { text: "tudo bem" } }),
      message({}),
    );
    await reply("tudo bem{Enter}");

    await waitFor(() =>
      expect(
        document.querySelector('[data-cy="pending-reply"]'),
      ).not.toBeInTheDocument(),
    );
    expect(await screen.findAllByText("tudo bem")).toHaveLength(1);
  });

  it("keeps a failed reply on screen, with the reason", async () => {
    messaging.getStatus.mockResolvedValue({
      messageId: "o1",
      status: "FAILED",
      failureReason: "rejected_by_whatsapp",
    });
    render();
    await screen.findByText("oi");
    await reply("tudo bem{Enter}");
    expect(
      await screen.findByText("O WhatsApp recusou a mensagem"),
    ).toBeInTheDocument();
    expect(screen.getByText("tudo bem")).toBeInTheDocument();
  });

  it("shows the message at once, with a clock, before the API answers", async () => {
    messaging.sendToChat.mockReturnValue(new Promise(() => {}));
    render();
    await screen.findByText("oi");
    await reply("tudo bem{Enter}");

    expect(screen.getByText("tudo bem")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Pendente" })).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("sends in the order it was typed, one at a time", async () => {
    let accept = (_: unknown) => {};
    messaging.sendToChat.mockReturnValueOnce(
      new Promise((resolve) => {
        accept = resolve;
      }),
    );
    render();
    await screen.findByText("oi");
    await reply("primeira{Enter}");
    await reply("segunda{Enter}");
    expect(messaging.sendToChat).toHaveBeenCalledTimes(1);

    accept({ messageId: "o1", status: "PENDING" });
    await waitFor(() => expect(messaging.sendToChat).toHaveBeenCalledTimes(2));
    expect(
      messaging.sendToChat.mock.calls.map(([, input]) => input.text),
    ).toEqual(["primeira", "segunda"]);
  });

  it("one that fails stays on screen, and trying again cannot send it twice", async () => {
    messaging.sendToChat.mockRejectedValueOnce(new Error("offline"));
    render();
    await screen.findByText("oi");
    await reply("tudo bem{Enter}");

    await userEvent.click(
      await screen.findByRole("button", { name: "Tentar de novo" }),
    );
    expect(
      await screen.findByRole("img", { name: "Pendente" }),
    ).toBeInTheDocument();
    await reply("tudo bem{Enter}"); // on purpose: another message
    await waitFor(() => expect(messaging.sendToChat).toHaveBeenCalledTimes(3));

    const [first, retry, another] = messaging.sendToChat.mock.calls.map(
      ([, , key]) => key,
    );
    expect(retry).toBe(first);
    expect(another).not.toBe(first);
  });

  it("shows only the time in a bubble, and the date where a day starts", async () => {
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    showMessages(
      message({ id: "m3", sentAt: new Date().toISOString() }),
      message({ id: "m2", sentAt: yesterday.toISOString() }),
      message({ id: "m1", sentAt: yesterday.toISOString() }),
    );
    render();
    await screen.findByText("Hoje");
    expect(
      [...document.querySelectorAll('[data-cy="day-separator"]')].map(
        (separator) => separator.textContent,
      ),
    ).toEqual(["Ontem", "Hoje"]);
  });

  it("shows WhatsApp's formatting", async () => {
    showMessages(message({ content: { text: "isto é *importante*" } }));
    render();
    expect((await screen.findByText("importante")).tagName).toBe("STRONG");
  });

  it.each([
    ["SERVER_ACK", "Enviada"],
    ["DELIVERY_ACK", "Entregue"],
    ["READ", "Lida"],
  ] as const)("shows how far our message got: %s", async (status, name) => {
    showMessages(message({ fromMe: true, status }));
    render();
    expect(await screen.findByRole("img", { name })).toBeInTheDocument();
  });

  it("shows no mark on a received message", async () => {
    render();
    await screen.findByText("oi");
    expect(
      within(screen.getByRole("log")).queryByRole("img"),
    ).not.toBeInTheDocument();
  });

  it("is read from the oldest message to the newest", async () => {
    showMessages(
      message({ id: "m2", content: { text: "depois" } }),
      message({ id: "m1", content: { text: "antes" } }),
    );
    render();
    const first = await screen.findByText("antes");
    expect(
      first.compareDocumentPosition(screen.getByText("depois")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("queues while the number is disconnected, and says so", async () => {
    render("DISCONNECTED");
    expect(await screen.findByText(/espera na fila/)).toBeInTheDocument();
    await reply("oi?{Enter}");
    await waitFor(() => expect(messaging.sendToChat).toHaveBeenCalled());
  });

  it("does not send from a number that cannot come back by itself", async () => {
    render("LOGGED_OUT");
    expect(await screen.findByText(/não pode enviar/)).toBeInTheDocument();
    await reply("oi?{Enter}");
    expect(
      screen.getByRole("button", { name: "Enviar mensagem" }),
    ).toBeDisabled();
    expect(messaging.sendToChat).not.toHaveBeenCalled();
  });
});
