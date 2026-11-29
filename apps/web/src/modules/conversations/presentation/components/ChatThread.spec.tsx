import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import type {
  Chat,
  ChatMessage,
} from "@/modules/conversations/domain/entities/Conversation";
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

const chat: Chat = {
  jid: "ana@lid",
  phone: "5511999990000",
  name: "Ana",
  isGroup: false,
  lastMessageAt: null,
  lastInboundAt: null,
};

const message = (overrides: Partial<ChatMessage>): ChatMessage => ({
  id: "m1",
  chatJid: chat.jid,
  waMessageId: "WA",
  senderName: "Ana",
  fromMe: false,
  status: null,
  type: "text",
  content: { text: "oi" },
  sentAt: "2026-01-01T12:00:00Z",
  ...overrides,
});

const showMessages = (...messages: ChatMessage[]) =>
  conversations.listMessages.mockResolvedValue({ messages, nextBefore: null });
const render = (deviceStatus: DeviceStatus = "CONNECTED") =>
  renderWithProviders(
    <ChatThread
      deviceId="d1"
      deviceStatus={deviceStatus}
      chat={chat}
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

  it("keeps the text after an error, and a new try cannot send it twice", async () => {
    messaging.sendToChat.mockRejectedValueOnce(new Error("offline"));
    render();
    await screen.findByText("oi");
    await reply("tudo bem{Enter}");
    await waitFor(() => expect(messaging.sendToChat).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("textbox")).toHaveValue("tudo bem");

    await reply("{Enter}");
    await waitFor(() => expect(screen.getByRole("textbox")).toHaveValue(""));
    await reply("tudo bem{Enter}"); // on purpose: another message
    await waitFor(() => expect(messaging.sendToChat).toHaveBeenCalledTimes(3));
    const [first, retry, another] = messaging.sendToChat.mock.calls.map(
      ([, , key]) => key,
    );
    expect(retry).toBe(first);
    expect(another).not.toBe(first);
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
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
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
