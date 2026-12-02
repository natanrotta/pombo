import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import {
  makeChat,
  makeInstagramDevice,
  makeInteraction,
  makeMessage,
} from "@/test/factories";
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
  instagram: {
    send: vi.fn(),
    uploadImage: vi.fn(),
    getInteractions: vi.fn(),
    previewPost: vi.fn(),
    previewMessage: vi.fn(),
    reply: vi.fn(),
    hide: vi.fn(),
  },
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
  lastInboundAt: fromNow(-HOUR),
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

describe("comments, mentions and shares", () => {
  const comment = message({
    id: "msg-c1",
    type: "comment",
    waMessageId: "comment:c-100",
    content: {
      text: "Quanto custa?",
      instagram: {
        post: {
          interactionId: "ix1",
          kind: "COMMENT",
          mediaId: "m-100",
          permalink: "https://www.instagram.com/p/abc/",
        },
      },
    },
  });

  beforeEach(() => {
    globalThis.URL.createObjectURL = vi.fn(() => "blob:post");
    globalThis.URL.revokeObjectURL = vi.fn();
    instagram.previewPost.mockResolvedValue(new Blob(["x"]));
    instagram.previewMessage.mockRejectedValue(
      new AppError("Gone", ErrorCodes.MEDIA_UNAVAILABLE, 410),
    );
  });

  it("a comment has its own bubble, with the post's picture and what can be done", async () => {
    load([comment]);
    instagram.getInteractions.mockResolvedValue([
      makeInteraction({ canReplyInPrivate: false }),
    ]);
    render();
    const bubble = await screen.findByText("Comentou na sua publicação");
    expect(bubble).toBeInTheDocument();
    expect(
      await screen.findByRole("img", { name: "Imagem da publicação" }),
    ).toHaveAttribute("src", "blob:post");
    expect(instagram.getInteractions).toHaveBeenCalledWith(
      "i1",
      ["ix1"],
      expect.anything(),
    );
    expect(instagram.previewPost).toHaveBeenCalledWith("i1", "m-100");
    expect(
      await screen.findByRole("button", { name: "Responder em público" }),
    ).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Responder no privado" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("link", { name: "Abrir no Instagram" }),
    ).toHaveAttribute("href", "https://www.instagram.com/p/abc/");
  });

  it("answers in public from the bubble, and hides it", async () => {
    load([comment]);
    instagram.getInteractions.mockResolvedValue([makeInteraction()]);
    instagram.reply.mockResolvedValue(makeInteraction());
    instagram.hide.mockResolvedValue(makeInteraction({ isHidden: true }));
    render();
    await userEvent.click(
      await screen.findByRole("button", { name: "Responder em público" }),
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByRole("textbox"), "R$ 10");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Enviar" }),
    );
    await waitFor(() =>
      expect(instagram.reply).toHaveBeenCalledWith(
        expect.objectContaining({ id: "ix1", deviceId: "i1" }),
        { kind: "PUBLIC", text: "R$ 10" },
        expect.any(String),
      ),
    );
    await userEvent.click(screen.getByRole("button", { name: "Ocultar" }));
    await waitFor(() =>
      expect(instagram.hide).toHaveBeenCalledWith(
        expect.objectContaining({ id: "ix1" }),
        true,
      ),
    );
    expect(await screen.findByText("Oculto")).toBeInTheDocument();
  });

  it("a shared post shows its picture, or says Meta does not show it", async () => {
    load([
      message({
        id: "msg-s1",
        type: "share",
        content: { media: {}, instagram: { post: { mediaId: "18012" } } },
      }),
    ]);
    render();
    expect(
      await screen.findByText("Compartilhou uma publicação"),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("A Meta não mostra mais esta imagem."),
    ).toBeInTheDocument();
    expect(instagram.previewMessage).toHaveBeenCalledWith("i1", "msg-s1");
    expect(screen.queryByText("Resposta de botão ou lista")).toBeNull();
  });

  it("a chat with only comments says why nothing can be sent", async () => {
    load([comment], null);
    instagram.getInteractions.mockResolvedValue([]);
    render({ chat: { ...chat, lastInboundAt: null, windowClosesAt: null } });
    expect(
      await screen.findByText(/Esta conversa só tem comentários e menções/),
    ).toBeInTheDocument();
    expect(input()).toBeDisabled();
  });
});
