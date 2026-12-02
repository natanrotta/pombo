import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { makeChat, makeInstagramDevice, makeMessage } from "@/test/factories";
import { renderWithProviders } from "@/test/render";
import type {
  Chat,
  ChatMessage,
} from "@/modules/conversations/domain/entities/Conversation";

const repositories = vi.hoisted(() => ({
  conversations: {
    listMessages: vi.fn(),
    markRead: vi.fn(),
    downloadMedia: vi.fn(),
  },
  instagram: { send: vi.fn(), uploadImage: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({ repositories }));

const { ChatThread } = await import("./ChatThread");

const { conversations, instagram } = repositories;

const HOUR = 3_600_000;
const fromNow = (ms: number) => new Date(Date.now() + ms).toISOString();

const chat = makeChat({
  type: "INSTAGRAM",
  deviceId: "i1",
  jid: null,
  phone: null,
  name: null,
  username: "ana.souza",
  unreadCount: 2,
});
const message = (overrides: Partial<ChatMessage> = {}) =>
  makeMessage({ chatJid: null, waMessageId: null, ...overrides });

const page = (
  messages: ChatMessage[],
  windowClosesAt: string | null = fromNow(5 * HOUR),
) => ({ messages, nextBefore: null, windowClosesAt, serverTime: fromNow(0) });
const load = (...args: Parameters<typeof page>) =>
  conversations.listMessages.mockResolvedValue(page(...args));

const render = (props: { chat?: Chat } = {}) =>
  renderWithProviders(
    <ChatThread
      device={makeInstagramDevice()}
      chat={chat}
      chatUpdatedAt={0}
      onBack={() => undefined}
      {...props}
    />,
  );
const input = () => screen.getByRole("textbox", { name: "Responder" });
const log = () => within(screen.getByRole("log"));

beforeEach(() => {
  vi.resetAllMocks();
  load([message()]);
  conversations.markRead.mockResolvedValue({ read: 2 });
  instagram.send.mockResolvedValue({
    messageId: "sent-1",
    chatId: "c1",
    status: "PENDING",
  });
});

describe("an Instagram conversation", () => {
  it("shows the @username and marks it as read once, on open", async () => {
    render();
    expect(
      await screen.findByRole("heading", { name: "@ana.souza" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(conversations.markRead).toHaveBeenCalledTimes(1),
    );
    expect(conversations.markRead.mock.calls[0][0]).toMatchObject({
      id: "c1",
      type: "INSTAGRAM",
    });
  });

  it("does not mark as read what has nothing unread", async () => {
    render({ chat: { ...chat, unreadCount: 0 } });
    await screen.findByRole("timer");
    expect(conversations.markRead).not.toHaveBeenCalled();
  });

  it("sends a text through Instagram, with its key", async () => {
    render();
    await screen.findByRole("timer");
    await userEvent.type(input(), "Oi, Ana{Enter}");
    await waitFor(() =>
      expect(instagram.send).toHaveBeenCalledWith(
        "i1",
        { chatId: "c1", message: { type: "text", text: "Oi, Ana" } },
        expect.any(String),
      ),
    );
  });

  it("counts the bytes, as Meta does", async () => {
    render();
    await screen.findByRole("timer");
    await userEvent.type(input(), "ção 👍");
    expect(screen.getByText("10/1000 bytes")).toBeInTheDocument();
  });

  it("labels what the person edited, deleted, and what a message is about", async () => {
    load([
      message({ id: "m1", editedAt: fromNow(-1000), content: { text: "Oi!" } }),
      message({ id: "m2", deletedAt: fromNow(-1000), content: null }),
      message({
        id: "m3",
        content: { text: "Que lindo", instagram: { context: "story_reply" } },
      }),
    ]);
    render();
    expect(await log().findByText("Editada")).toBeInTheDocument();
    expect(
      log().getByText("Mensagem apagada pela pessoa."),
    ).toBeInTheDocument();
    expect(log().getByText("Respondeu a um story")).toBeInTheDocument();
    expect(log().queryByText(/Não foi possível ler/)).not.toBeInTheDocument();
  });

  // ── Negative path ──
  it("closed, says that nothing can be sent, with no template to offer", async () => {
    load([message()], fromNow(-HOUR));
    render();
    expect(
      await screen.findByText(/Passaram mais de 24h desde a última mensagem/),
    ).toBeInTheDocument();
    expect(input()).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Anexar imagem" }),
    ).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Escolher modelo" }),
    ).not.toBeInTheDocument();
  });

  it("refuses a text over 1000 bytes before it asks anything", async () => {
    render();
    await screen.findByRole("timer");
    // 251 emojis are 1004 bytes.
    await userEvent.click(input());
    await userEvent.paste("👍".repeat(251));
    expect(
      screen.getByText(/passa do limite de 1000 bytes/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Enviar mensagem" }),
    ).toBeDisabled();
  });

  it("a send refused for the window says why, with no template", async () => {
    instagram.send.mockRejectedValue(
      new AppError("Janela fechada", ErrorCodes.WINDOW_CLOSED, 409),
    );
    render();
    await screen.findByRole("timer");
    await userEvent.type(input(), "Oi{Enter}");
    expect(
      await log().findByText(/Só é possível responder quando ela escrever/),
    ).toBeInTheDocument();
    expect(
      log().queryByRole("button", { name: "Escolher modelo" }),
    ).not.toBeInTheDocument();
  });
});
