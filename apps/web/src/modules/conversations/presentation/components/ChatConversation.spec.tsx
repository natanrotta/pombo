import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { VirtuosoMockContext } from "react-virtuoso";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import {
  makeChat,
  makeInstagramDevice,
  makeInteraction,
  makeMessage,
  makeOfficialDevice,
  makeWhatsAppDevice,
} from "@/test/factories";
import { renderWithProviders } from "@/test/render";

const repositories = vi.hoisted(() => ({
  conversations: {
    listMessages: vi.fn(),
    findMessage: vi.fn(),
    markRead: vi.fn(),
    findInboxChats: vi.fn(),
    react: vi.fn(),
    deleteMessage: vi.fn(),
    deleteChat: vi.fn(),
  },
  messaging: { send: vi.fn(), getSent: vi.fn(), uploadMedia: vi.fn() },
  official: { send: vi.fn() },
  instagram: {
    getInteractions: vi.fn(),
    reply: vi.fn(),
    previewPost: vi.fn(),
    previewMessage: vi.fn(),
  },
}));
vi.mock("@/core/di/repositories", () => ({ repositories }));
const toaster = vi.hoisted(() => ({ create: vi.fn(), isVisible: vi.fn() }));
vi.mock("@/components/ui/toaster", () => ({ toaster }));

const { ChatConversation } = await import("./ChatConversation");
const { ChatSendsProvider } =
  await import("@/modules/conversations/presentation/context/ChatSendsProvider");
const { conversations, messaging, instagram } = repositories;

const page = (
  messages: ReturnType<typeof makeMessage>[],
  windowClosesAt: string | null = null,
) => ({
  messages,
  nextBefore: null,
  nextAfter: null,
  windowClosesAt,
  serverTime: new Date().toISOString(),
});

const renderConversation = (ui: ReactElement) =>
  renderWithProviders(
    <VirtuosoMockContext.Provider
      value={{ viewportHeight: 600, itemHeight: 60 }}
    >
      <ChatSendsProvider>{ui}</ChatSendsProvider>
    </VirtuosoMockContext.Provider>,
  );

const props = {
  chatUpdatedAt: 0,
  now: Date.now(),
  onBack: () => undefined,
};

const field = () => screen.getByRole("textbox", { name: "Mensagem" });

beforeEach(() => {
  vi.resetAllMocks();
  conversations.markRead.mockResolvedValue({ read: 1 });
  conversations.findInboxChats.mockResolvedValue([]);
  conversations.listMessages.mockResolvedValue(
    page([makeMessage({ id: "m1", content: { text: "Olá" } })]),
  );
});

describe("ChatConversation", () => {
  it("shows what is written at once, and keeps its line when the chat has it", async () => {
    messaging.send.mockResolvedValue({ messageId: "srv1", status: "PENDING" });
    renderConversation(
      <ChatConversation
        device={makeWhatsAppDevice({ id: "d1" })}
        chat={makeChat({ id: "c1", deviceId: "d1" })}
        {...props}
      />,
    );
    await screen.findByText("Olá");
    conversations.listMessages.mockResolvedValue(
      page([
        makeMessage({
          id: "srv1",
          fromMe: true,
          status: "SERVER_ACK",
          sentAt: new Date().toISOString(),
          content: { text: "tudo bem?" },
        }),
        makeMessage({ id: "m1", content: { text: "Olá" } }),
      ]),
    );
    await userEvent.type(field(), "tudo bem?{Enter}");
    expect(await screen.findByText("tudo bem?")).toBeInTheDocument();

    await waitFor(() =>
      expect(conversations.listMessages).toHaveBeenCalledTimes(2),
    );
    await waitFor(() =>
      expect(screen.getAllByText("tudo bem?")).toHaveLength(1),
    );
  });

  it("offers to try a refused send again, or to discard it", async () => {
    messaging.send.mockRejectedValue(
      new AppError("Fora do ar", ErrorCodes.VALIDATION_ERROR, 400),
    );
    renderConversation(
      <ChatConversation
        device={makeWhatsAppDevice({ id: "d1" })}
        chat={makeChat({ id: "c1", deviceId: "d1" })}
        {...props}
      />,
    );
    await screen.findByText("Olá");
    await userEvent.type(field(), "oi{Enter}");
    const failure = await screen.findByText(
      "Não enviada · o servidor recusou. Tente de novo ou descarte",
    );
    expect(failure).toBeInTheDocument();

    // jsdom never scrolls, so Virtuoso keeps its lines `visibility: hidden`
    // while it waits to reach the newest one: they are queried as hidden.
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Tentar novamente",
        hidden: true,
      }),
    );
    await waitFor(() => expect(messaging.send).toHaveBeenCalledTimes(2));
    const keys = messaging.send.mock.calls.map((call) => call[2] as string);
    expect(keys[0]).toBe(keys[1]);

    await userEvent.click(
      await screen.findByRole("button", { name: "Descartar", hidden: true }),
    );
    await waitFor(() =>
      expect(screen.queryByText("oi")).not.toBeInTheDocument(),
    );
  });

  it("still shows a refused send, with its retry, after another chat was open", async () => {
    messaging.send.mockRejectedValue(
      new AppError("Fora do ar", ErrorCodes.VALIDATION_ERROR, 400),
    );
    const device = makeWhatsAppDevice({ id: "d1" });
    const first = makeChat({ id: "c1", deviceId: "d1" });
    const other = makeChat({ id: "c2", deviceId: "d1" });
    const view = (chat: typeof first) => (
      <VirtuosoMockContext.Provider
        value={{ viewportHeight: 600, itemHeight: 60 }}
      >
        <ChatSendsProvider>
          <ChatConversation
            key={chat.id}
            device={device}
            chat={chat}
            {...props}
          />
        </ChatSendsProvider>
      </VirtuosoMockContext.Provider>
    );
    const { rerender } = renderWithProviders(view(first));
    await screen.findByText("Olá");
    await userEvent.type(field(), "oi{Enter}");
    await screen.findByText(/o servidor recusou/);

    rerender(view(other));
    await waitFor(() =>
      expect(screen.queryByText(/o servidor recusou/)).not.toBeInTheDocument(),
    );
    rerender(view(first));
    expect(await screen.findByText(/o servidor recusou/)).toBeInTheDocument();
    expect(
      await screen.findByRole("button", {
        name: "Tentar novamente",
        hidden: true,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Descartar", hidden: true }),
    ).toBeInTheDocument();
  });

  it("asks for a model, not a retry, when the window closed under a send", async () => {
    const closesAt = new Date(Date.now() + 60 * 60_000).toISOString();
    conversations.listMessages.mockResolvedValue(
      page([makeMessage({ id: "m1", content: { text: "Olá" } })], closesAt),
    );
    messaging.send.mockRejectedValue(
      new AppError("Fechou", ErrorCodes.WINDOW_CLOSED, 422),
    );
    renderConversation(
      <ChatConversation
        device={makeOfficialDevice({ id: "d1" })}
        chat={makeChat({
          id: "c1",
          deviceId: "d1",
          type: "WHATSAPP_OFFICIAL",
          windowClosesAt: closesAt,
        })}
        {...props}
      />,
    );
    await screen.findByText("Olá");
    await userEvent.type(field(), "oi{Enter}");
    expect(
      await screen.findByText(/Escolha um modelo para retomar/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Tentar novamente", hidden: true }),
    ).not.toBeInTheDocument();
  });

  it("marks what is unread as read while it is on screen", async () => {
    renderConversation(
      <ChatConversation
        device={makeWhatsAppDevice({ id: "d1" })}
        chat={makeChat({ id: "c1", deviceId: "d1", unreadCount: 3 })}
        {...props}
      />,
    );
    await waitFor(() =>
      expect(conversations.markRead).toHaveBeenCalledTimes(1),
    );
  });

  it("shows the 24 h window of an official chat, and its details", async () => {
    const closesAt = new Date(Date.now() + 90 * 60_000).toISOString();
    conversations.listMessages.mockResolvedValue(
      page([makeMessage({ id: "m1", content: { text: "Olá" } })], closesAt),
    );
    renderConversation(
      <ChatConversation
        device={makeOfficialDevice({ id: "d1", name: "Vendas" })}
        chat={makeChat({
          id: "c1",
          deviceId: "d1",
          type: "WHATSAPP_OFFICIAL",
          name: "Ana",
          phone: "5548999999999",
          windowClosesAt: closesAt,
        })}
        {...props}
      />,
    );
    await screen.findByText("Olá");
    const indicator = screen.getByTitle(
      "Janela de 24 h para responder com texto livre",
    );
    expect(indicator).toHaveAttribute("data-band", "expiring");
    expect(
      within(indicator).getByText("Janela termina em"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Modelos" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Detalhes" }));
    const details = await screen.findByRole("dialog");
    expect(within(details).getByText("Vendas")).toBeInTheDocument();
    expect(within(details).getByText("Abrir dispositivo")).toBeInTheDocument();
  });

  it("has no window on a QR code number", async () => {
    renderConversation(
      <ChatConversation
        device={makeWhatsAppDevice({ id: "d1" })}
        chat={makeChat({ id: "c1", deviceId: "d1" })}
        {...props}
      />,
    );
    await screen.findByText("Olá");
    expect(
      screen.queryByTitle("Janela de 24 h para responder com texto livre"),
    ).not.toBeInTheDocument();
  });

  it("answers an Instagram comment from the menu of its bubble, in a dialog", async () => {
    const interaction = makeInteraction({
      id: "ix1",
      deviceId: "i1",
      replies: [
        {
          id: "r1",
          kind: "PUBLIC",
          text: "Já respondemos",
          source: "dashboard",
          status: "SERVER_ACK",
          errorReason: null,
          createdAt: "2026-01-01T12:05:00Z",
        },
      ],
    });
    instagram.getInteractions.mockResolvedValue([interaction]);
    instagram.previewPost.mockRejectedValue(new Error("gone"));
    instagram.reply.mockResolvedValue(interaction);
    conversations.listMessages.mockResolvedValue(
      page([
        makeMessage({
          id: "m1",
          type: "comment",
          content: {
            text: "Quanto custa?",
            instagram: {
              post: { interactionId: "ix1", mediaId: "m-100" },
            },
          } as never,
        }),
      ]),
    );
    renderConversation(
      <ChatConversation
        device={makeInstagramDevice({ id: "i1" })}
        chat={makeChat({
          id: "c1",
          deviceId: "i1",
          type: "INSTAGRAM",
          lastInboundAt: null,
          windowClosesAt: null,
        })}
        {...props}
      />,
    );
    // No block of buttons under the card: its answers are one quiet line.
    expect(
      await screen.findByRole("button", { name: /1 resposta/, hidden: true }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Responder no privado" }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Mais ações", hidden: true }),
    );
    expect(
      await screen.findByRole("menuitem", { name: "Responder em público" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: "Ocultar" }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Responder no privado" }),
    );
    const dialog = await screen.findByRole("dialog", { hidden: true });
    await userEvent.type(
      within(dialog).getByRole("textbox", {
        name: "Responder no privado",
        hidden: true,
      }),
      "Te chamei{Enter}",
    );
    await waitFor(() =>
      expect(instagram.reply).toHaveBeenCalledWith(
        interaction,
        { kind: "PRIVATE", text: "Te chamei" },
        expect.any(String),
      ),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { hidden: true }),
      ).not.toBeInTheDocument(),
    );
    // The conversation's own field stays the chat.
    expect(instagram.reply).toHaveBeenCalledTimes(1);
  });

  describe("an Instagram conversation", () => {
    const renderInstagram = () =>
      renderConversation(
        <ChatConversation
          device={makeInstagramDevice({ id: "i1" })}
          chat={makeChat({
            id: "c1",
            deviceId: "i1",
            type: "INSTAGRAM",
            jid: null,
            phone: null,
            name: "Ana",
            lastInboundAt: new Date().toISOString(),
          })}
          {...props}
        />,
      );
    const inWindow = () => new Date(Date.now() + 12 * 3600_000).toISOString();

    it("says who answered whom above the bubble", async () => {
      conversations.listMessages.mockResolvedValue(
        page(
          [
            makeMessage({
              id: "m3",
              waMessageId: "mid-3",
              senderName: null,
              content: { text: "Perfeito", quotedWaMessageId: "mid-2" },
            }),
            makeMessage({
              id: "m2",
              waMessageId: "mid-2",
              fromMe: true,
              senderName: null,
              content: { text: "Temos sim", quotedWaMessageId: "mid-1" },
            }),
            makeMessage({
              id: "m1",
              waMessageId: "mid-1",
              senderName: null,
              content: { text: "Tem no azul?" },
            }),
          ],
          inWindow(),
        ),
      );
      renderInstagram();

      expect(
        await screen.findByText("Você respondeu a Ana"),
      ).toBeInTheDocument();
      expect(screen.getByText("Ana respondeu a você")).toBeInTheDocument();
    });

    it("answers a direct message with the chip, inside the window", async () => {
      conversations.listMessages.mockResolvedValue(
        page(
          [
            makeMessage({
              id: "m1",
              waMessageId: "mid-1",
              senderName: null,
              sentAt: new Date(Date.now() - 60_000).toISOString(),
              content: { text: "Tem no azul?" },
            }),
          ],
          inWindow(),
        ),
      );
      renderInstagram();

      await userEvent.click(
        await screen.findByRole("button", { name: "Responder", hidden: true }),
      );
      expect(await screen.findByText("Respondendo a Ana")).toBeInTheDocument();
    });

    it("says when the person saw our last message", async () => {
      // Counted by the server's clock (`now`).
      const readAt = new Date(props.now - 2 * 3600_000).toISOString();
      conversations.listMessages.mockResolvedValue(
        page(
          [
            makeMessage({
              id: "m2",
              waMessageId: "mid-2",
              fromMe: true,
              status: "READ",
              readAt,
              content: { text: "Temos sim" },
            }),
            makeMessage({
              id: "m1",
              waMessageId: "mid-1",
              fromMe: true,
              status: "READ",
              readAt,
              content: { text: "Oi!" },
            }),
          ],
          inWindow(),
        ),
      );
      renderInstagram();

      const seen = await screen.findByText("Visto · há 2 h");
      expect(seen.closest('[data-cy="chat-row"]')).toHaveTextContent(
        "Temos sim",
      );
      expect(screen.getAllByText(/^Visto/)).toHaveLength(1);
    });

    it("shows only the ticks while it is not seen", async () => {
      conversations.listMessages.mockResolvedValue(
        page(
          [
            makeMessage({
              id: "m1",
              waMessageId: "mid-1",
              fromMe: true,
              status: "DELIVERY_ACK",
              content: { text: "Oi!" },
            }),
          ],
          inWindow(),
        ),
      );
      renderInstagram();

      expect(await screen.findByText("Oi!")).toBeInTheDocument();
      expect(screen.queryByText(/^Visto/)).not.toBeInTheDocument();
    });
  });

  it("goes from a quote to the message it answers, and marks it", async () => {
    // Newest first, as the API pages them.
    conversations.listMessages.mockResolvedValue(
      page([
        makeMessage({
          id: "m2",
          waMessageId: "WA-2",
          fromMe: true,
          content: { text: "Às 10h", quotedWaMessageId: "WA-1" },
        }),
        makeMessage({
          id: "m1",
          waMessageId: "WA-1",
          senderName: "Ana",
          content: { text: "Que horas?" },
        }),
      ]),
    );
    renderConversation(
      <ChatConversation
        device={makeWhatsAppDevice({ id: "d1" })}
        chat={makeChat({ id: "c1", deviceId: "d1" })}
        {...props}
      />,
    );

    await userEvent.click(
      await screen.findByRole("button", {
        name: "Ir para a mensagem de Ana: Que horas?",
      }),
    );

    const original = screen
      .getAllByText("Que horas?")
      .map((text) => text.closest<HTMLElement>('[data-cy="chat-row"]'))
      .find((row) => row && !row.querySelector('[data-cy="bubble-quote"]'));
    await waitFor(() =>
      expect(original).toHaveAttribute("data-highlighted", "true"),
    );
    expect(original).toHaveFocus();

    // The same quote again, while the line is still tinted: it goes back.
    const quote = screen.getByRole("button", {
      name: "Ir para a mensagem de Ana: Que horas?",
    });
    quote.focus();
    await userEvent.click(quote);
    await waitFor(() => expect(original).toHaveFocus());
  });

  it("draws a file by where the API has it", async () => {
    conversations.listMessages.mockResolvedValue(
      page([
        makeMessage({
          id: "m2",
          type: "image",
          content: { media: { mimeType: "image/jpeg" } },
          media: { id: "f2", status: "unavailable" },
        }),
        makeMessage({
          id: "m1",
          type: "image",
          content: { media: { mimeType: "image/jpeg" } },
          media: { id: "f1", status: "failed" },
        }),
      ]),
    );
    renderConversation(
      <ChatConversation
        device={makeWhatsAppDevice({ id: "d1" })}
        chat={makeChat({ id: "c1", deviceId: "d1" })}
        {...props}
      />,
    );

    // A copy that gave up is still read live from the channel.
    expect(
      await screen.findByRole("img", { name: "Imagem", hidden: true }),
    ).toHaveAttribute("src", expect.stringMatching(/\/media\/f1$/));
    expect(screen.getByText("Mídia indisponível")).toBeInTheDocument();
  });

  describe("the actions of a message", () => {
    const renderQr = () =>
      renderConversation(
        <ChatConversation
          device={makeWhatsAppDevice({ id: "d1" })}
          chat={makeChat({ id: "c1", deviceId: "d1", name: "Ana" })}
          {...props}
        />,
      );
    // jsdom never scrolls, so Virtuoso keeps its lines hidden.
    const button = (name: string) =>
      screen.findByRole("button", { name, hidden: true });
    const recent = () => new Date(Date.now() - 60_000).toISOString();

    beforeEach(() => {
      conversations.listMessages.mockResolvedValue(
        page([
          makeMessage({
            id: "m1",
            waMessageId: "WA-1",
            sentAt: recent(),
            content: { text: "Qual o preço?" },
          }),
        ]),
      );
      messaging.getSent.mockResolvedValue({
        messageId: "q1",
        status: "PENDING",
      });
    });

    it("reacts at once, with the emoji picked", async () => {
      conversations.react.mockResolvedValue({
        messageId: "q1",
        status: "PENDING",
      });
      renderQr();
      await userEvent.click(await button("Reagir"));
      await userEvent.click(await button("👍"));
      expect(
        await screen.findByLabelText(/Reações: .*👍/, { selector: "*" }),
      ).toBeInTheDocument();
      await waitFor(() =>
        expect(conversations.react).toHaveBeenCalledWith(
          "d1",
          "m1",
          "👍",
          expect.any(String),
        ),
      );
    });

    it("answers a message: the chip, then the send that quotes it", async () => {
      messaging.send.mockResolvedValue({
        messageId: "srv1",
        status: "PENDING",
      });
      renderQr();
      await userEvent.click(await button("Responder"));
      expect(await screen.findByText("Respondendo a Ana")).toBeInTheDocument();
      await waitFor(() => expect(field()).toHaveFocus());

      await userEvent.type(field(), "R$ 10{Enter}");
      await waitFor(() => expect(messaging.send).toHaveBeenCalled());
      expect(messaging.send.mock.calls[0][1]).toEqual({
        to: { chatId: "c1" },
        message: { type: "text", text: "R$ 10" },
        replyToMessageId: "m1",
      });
      expect(screen.queryByText("Respondendo a Ana")).not.toBeInTheDocument();
    });

    it("copies the text, and says so", async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText },
        configurable: true,
      });
      renderQr();
      await userEvent.click(await button("Mais ações"));
      await userEvent.click(
        await screen.findByRole("menuitem", { name: "Copiar texto" }),
      );
      expect(writeText).toHaveBeenCalledWith("Qual o preço?");
      await waitFor(() =>
        expect(toaster.create).toHaveBeenCalledWith(
          expect.objectContaining({ type: "success", title: "Texto copiado" }),
        ),
      );
    });

    it("deletes theirs for me once confirmed, all by the keyboard, and keeps the focus on its line", async () => {
      const gone = makeMessage({
        id: "m1",
        waMessageId: "WA-1",
        sentAt: recent(),
        content: {},
        deletedAt: new Date().toISOString(),
        deletedScope: "me",
      });
      // The API has it deleted once it answers.
      conversations.deleteMessage.mockImplementation(async () => {
        conversations.listMessages.mockResolvedValue(page([gone]));
        return null;
      });
      renderQr();
      const more = await button("Mais ações");
      more.focus();
      await userEvent.keyboard("{Enter}");
      const item = await screen.findByRole("menuitem", {
        name: "Apagar para mim",
      });
      const menu = screen.getByRole("menu");
      await waitFor(() => expect(menu).toHaveFocus());
      await userEvent.keyboard("{End}");
      await waitFor(() => expect(item).toHaveAttribute("data-highlighted"));
      await userEvent.keyboard("{Enter}");
      const dialog = await screen.findByRole("alertdialog", {
        name: "Apagar esta mensagem?",
      });
      expect(
        within(dialog).getByText(/Ela some só para a sua equipe no Pingo/),
      ).toBeInTheDocument();
      expect(conversations.deleteMessage).not.toHaveBeenCalled();

      const confirm = within(dialog).getByRole("button", { name: "Apagar" });
      await waitFor(() => expect(document.activeElement).not.toBe(confirm));
      confirm.focus();
      await userEvent.keyboard("{Enter}");
      await waitFor(() =>
        expect(conversations.deleteMessage).toHaveBeenCalledWith(
          "d1",
          "m1",
          "me",
          expect.any(String),
        ),
      );
      expect(
        await screen.findByText("Você apagou esta mensagem"),
      ).toBeInTheDocument();
      expect(screen.queryByText("Qual o preço?")).not.toBeInTheDocument();
      // Its bar is gone: the line has the focus, never the page.
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen
            .getByText("Você apagou esta mensagem")
            .closest('[data-cy="chat-row"]'),
        ),
      );
      // The release read the newest page again, which says it is deleted.
      await waitFor(() =>
        expect(conversations.listMessages).toHaveBeenCalledTimes(2),
      );
      expect(screen.getByText("Você apagou esta mensagem")).toBeInTheDocument();
    });
  });

  describe("deleting the conversation", () => {
    const openDelete = async () => {
      await userEvent.click(screen.getByRole("button", { name: "Detalhes" }));
      const details = await screen.findByRole("dialog");
      await userEvent.click(
        within(details).getByRole("button", { name: "Apagar conversa" }),
      );
      return screen.findByRole("alertdialog");
    };

    it("asks first, then closes the conversation and says it is gone", async () => {
      conversations.deleteChat.mockResolvedValue(undefined);
      const onBack = vi.fn();
      renderConversation(
        <ChatConversation
          device={makeWhatsAppDevice({ id: "d1" })}
          chat={makeChat({ id: "c1", deviceId: "d1" })}
          {...props}
          onBack={onBack}
        />,
      );
      await screen.findByText("Olá");

      const ask = await openDelete();
      expect(
        within(ask).getByText(/a pessoa não é avisada/),
      ).toBeInTheDocument();
      expect(conversations.deleteChat).not.toHaveBeenCalled();

      await userEvent.click(
        within(ask).getByRole("button", { name: "Apagar conversa" }),
      );
      expect(onBack).toHaveBeenCalledTimes(1);
      await waitFor(() =>
        expect(conversations.deleteChat).toHaveBeenCalledWith("c1"),
      );
      await waitFor(() =>
        expect(toaster.create).toHaveBeenCalledWith(
          expect.objectContaining({
            type: "success",
            title: "Conversa apagada",
          }),
        ),
      );
    });

    it("keeps the conversation when the ask is cancelled", async () => {
      const onBack = vi.fn();
      renderConversation(
        <ChatConversation
          device={makeWhatsAppDevice({ id: "d1" })}
          chat={makeChat({ id: "c1", deviceId: "d1" })}
          {...props}
          onBack={onBack}
        />,
      );
      await screen.findByText("Olá");

      const ask = await openDelete();
      await userEvent.click(
        within(ask).getByRole("button", { name: "Cancelar" }),
      );

      expect(conversations.deleteChat).not.toHaveBeenCalled();
      expect(onBack).not.toHaveBeenCalled();
    });
  });
});
