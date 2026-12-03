import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  makeChat,
  makeInstagramDevice,
  makeInteraction,
  makeOfficialDevice,
  makeWhatsAppDevice,
} from "@/test/factories";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { renderWithProviders } from "@/test/render";
import type { MessagingWindow } from "@/modules/conversations/presentation/hooks/useMessagingWindow";

const repositories = vi.hoisted(() => ({
  instagram: { reply: vi.fn() },
  messaging: { uploadMedia: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({ repositories }));

const { ConversationComposer } = await import("./ConversationComposer");

const OPEN: MessagingWindow = {
  state: "open",
  band: "open",
  minutesLeft: 600,
  fraction: 0.4,
};
const CLOSED: MessagingWindow = {
  state: "closed",
  band: "closed",
  minutesLeft: 0,
  fraction: 0,
};

type Props = Parameters<typeof ConversationComposer>[0];

const renderComposer = (overrides: Partial<Props> = {}) => {
  const onSend = vi.fn();
  const onReplyTargetChange = vi.fn();
  renderWithProviders(
    <ConversationComposer
      chat={makeChat()}
      device={makeWhatsAppDevice()}
      messagingWindow={OPEN}
      interactions={[]}
      replyTarget={null}
      onReplyTargetChange={onReplyTargetChange}
      onSend={onSend}
      {...overrides}
    />,
  );
  return { onSend, onReplyTargetChange };
};

const field = () => screen.getByRole("textbox", { name: "Mensagem" });

beforeEach(() => {
  vi.resetAllMocks();
});

describe("ConversationComposer", () => {
  it("sends on Enter, and Shift+Enter only breaks the line", async () => {
    const { onSend } = renderComposer();
    await userEvent.type(field(), "oi{Shift>}{Enter}{/Shift}tudo bem");
    expect(onSend).not.toHaveBeenCalled();
    expect(field()).toHaveValue("oi\ntudo bem");

    await userEvent.type(field(), "{Enter}");
    expect(onSend).toHaveBeenCalledWith(
      { kind: "channel", message: { type: "text", text: "oi\ntudo bem" } },
      { type: "text", content: { text: "oi\ntudo bem" } },
      null,
    );
    expect(field()).toHaveValue("");
  });

  it("sends nothing that is only spaces", async () => {
    const { onSend } = renderComposer();
    await userEvent.type(field(), "   {Enter}");
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Enviar" })).toBeDisabled();
  });

  it("offers models only on an official number", () => {
    renderComposer();
    expect(
      screen.queryByRole("button", { name: "Modelos" }),
    ).not.toBeInTheDocument();
  });

  it("offers models on an official number, and only a model once its window closed", () => {
    renderComposer({ device: makeOfficialDevice(), messagingWindow: CLOSED });
    expect(
      screen.getByText(
        "A janela de 24 h fechou. Envie um modelo para retomar.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Escolher modelo" }),
    ).toBeInTheDocument();
    // Retargeted on purpose (E23 review): the composer stays, disabled under
    // the bar, so a draft outlives the closed window.
    expect(field()).toBeDisabled();
  });

  it("keeps the draft under the closed window's bar, and gives it back when the window opens", async () => {
    const props = {
      chat: makeChat({ type: "WHATSAPP_OFFICIAL" }),
      device: makeOfficialDevice(),
      interactions: [],
      replyTarget: null,
      onReplyTargetChange: () => undefined,
      onSend: () => undefined,
    };
    const { rerender } = renderWithProviders(
      <ConversationComposer {...props} messagingWindow={OPEN} />,
    );
    await userEvent.type(field(), "Segue o orçamento");

    rerender(<ConversationComposer {...props} messagingWindow={CLOSED} />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "A janela de 24 h fechou",
    );
    expect(field()).toBeDisabled();
    expect(field()).toHaveValue("Segue o orçamento");

    rerender(<ConversationComposer {...props} messagingWindow={OPEN} />);
    expect(field()).toBeEnabled();
    expect(field()).toHaveValue("Segue o orçamento");
  });

  it("says why a number that cannot send now does not send", () => {
    renderComposer({
      device: makeWhatsAppDevice({ status: "LOGGED_OUT" }),
    });
    expect(
      screen.getByText(/Este número não pode enviar agora/),
    ).toBeInTheDocument();
    expect(field()).toBeDisabled();
  });

  it("answers a comment in public when the Direct is closed, once per key, and empties the draft", async () => {
    const interaction = makeInteraction({ canReplyInPrivate: false });
    repositories.instagram.reply.mockResolvedValue(interaction);
    const { onSend } = renderComposer({
      chat: makeChat({ type: "INSTAGRAM", lastInboundAt: null }),
      device: makeInstagramDevice(),
      messagingWindow: { ...CLOSED, state: "never" },
      interactions: [interaction],
    });
    expect(screen.getByText(/Respondendo a @ana/)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Em público/ })).toBeChecked();

    await userEvent.type(
      screen.getByRole("textbox", { name: "Mensagem" }),
      "Custa 10{Enter}",
    );
    await waitFor(() =>
      expect(repositories.instagram.reply).toHaveBeenCalledWith(
        { ...interaction },
        { kind: "PUBLIC", text: "Custa 10" },
        expect.any(String),
      ),
    );
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: "Mensagem" })).toHaveValue(""),
    );
    expect(onSend).not.toHaveBeenCalled();
  });

  it("keeps the key of an answer only while its text stays the same", async () => {
    const interaction = makeInteraction({ canReplyInPrivate: false });
    // An answered refusal: an error with no answer would be tried once more
    // by itself, a second later, and that try would land in the next test.
    repositories.instagram.reply.mockRejectedValue(
      new AppError("Too many requests", ErrorCodes.PUBLIC_RATE_LIMIT, 429),
    );
    renderComposer({
      chat: makeChat({ type: "INSTAGRAM", lastInboundAt: null }),
      device: makeInstagramDevice(),
      messagingWindow: { ...CLOSED, state: "never" },
      interactions: [interaction],
    });
    await userEvent.type(field(), "Custa 10{Enter}");
    await waitFor(() =>
      expect(repositories.instagram.reply).toHaveBeenCalledTimes(1),
    );
    // The same text again: the same key, so it is posted once.
    await userEvent.type(field(), "{Enter}");
    await waitFor(() =>
      expect(repositories.instagram.reply).toHaveBeenCalledTimes(2),
    );
    // Another text: the API would refuse the old key for it.
    await userEvent.type(field(), "0{Enter}");
    await waitFor(() =>
      expect(repositories.instagram.reply).toHaveBeenCalledTimes(3),
    );
    const keys = repositories.instagram.reply.mock.calls.map(
      (call) => call[2] as string,
    );
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
    expect(field()).toHaveValue("Custa 100");
  });

  it("keeps answering the same comment when a newer one arrives", async () => {
    const first = makeInteraction({
      id: "ix1",
      username: "ana",
      canReplyInPrivate: false,
    });
    const props = {
      chat: makeChat({ type: "INSTAGRAM", lastInboundAt: null }),
      device: makeInstagramDevice(),
      messagingWindow: { ...CLOSED, state: "never" as const },
      replyTarget: null,
      onReplyTargetChange: () => undefined,
      onSend: () => undefined,
    };
    const { rerender } = renderWithProviders(
      <ConversationComposer {...props} interactions={[first]} />,
    );
    expect(screen.getByText(/Respondendo a @ana/)).toBeInTheDocument();
    await userEvent.type(field(), "Custa 10");

    rerender(
      <ConversationComposer
        {...props}
        interactions={[
          first,
          makeInteraction({
            id: "ix2",
            username: "bia",
            canReplyInPrivate: false,
          }),
        ]}
      />,
    );
    expect(screen.getByText(/Respondendo a @ana/)).toBeInTheDocument();
    expect(field()).toHaveValue("Custa 10");
  });

  it("never turns a Direct draft into a public answer when the window closes", async () => {
    const interaction = makeInteraction({ canReplyInPrivate: false });
    const onSend = vi.fn();
    const props = {
      chat: makeChat({ type: "INSTAGRAM" }),
      device: makeInstagramDevice(),
      interactions: [interaction],
      replyTarget: null,
      onReplyTargetChange: () => undefined,
      onSend,
    };
    const { rerender } = renderWithProviders(
      <ConversationComposer {...props} messagingWindow={OPEN} />,
    );
    await userEvent.type(field(), "Te passo o valor no privado");

    rerender(<ConversationComposer {...props} messagingWindow={CLOSED} />);
    expect(screen.queryByText(/Respondendo a/)).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Escolha onde responder",
    );
    expect(screen.getByRole("button", { name: "Enviar" })).toBeDisabled();
    await userEvent.type(field(), "{Enter}");
    expect(repositories.instagram.reply).not.toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();

    // Chosen explicitly: now it goes, in public.
    repositories.instagram.reply.mockResolvedValue(interaction);
    await userEvent.click(screen.getByRole("radio", { name: /Em público/ }));
    expect(screen.getByText(/Respondendo a @ana/)).toBeInTheDocument();
    await userEvent.type(field(), "{Enter}");
    await waitFor(() =>
      expect(repositories.instagram.reply).toHaveBeenCalledWith(
        interaction,
        { kind: "PUBLIC", text: "Te passo o valor no privado" },
        expect.any(String),
      ),
    );
  });

  it("goes back to the default after an answer to the chosen comment", async () => {
    const interaction = makeInteraction();
    repositories.instagram.reply.mockResolvedValue(interaction);
    const { onReplyTargetChange } = renderComposer({
      chat: makeChat({ type: "INSTAGRAM" }),
      device: makeInstagramDevice(),
      interactions: [interaction],
      replyTarget: { interactionId: interaction.id, kind: "PRIVATE" },
    });
    await userEvent.type(field(), "Te chamei{Enter}");
    await waitFor(() =>
      expect(repositories.instagram.reply).toHaveBeenCalledWith(
        interaction,
        { kind: "PRIVATE", text: "Te chamei" },
        expect.any(String),
      ),
    );
    await waitFor(() => expect(onReplyTargetChange).toHaveBeenCalledWith(null));
  });

  it("does not offer the Direct for a comment whose one private answer was used", () => {
    renderComposer({
      chat: makeChat({ type: "INSTAGRAM", lastInboundAt: null }),
      device: makeInstagramDevice(),
      messagingWindow: { ...CLOSED, state: "never" },
      interactions: [makeInteraction({ canReplyInPrivate: false })],
    });
    expect(screen.getByRole("radio", { name: /Em público/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /No Direct/ })).toBeDisabled();
  });

  it("keeps the draft when an answer is refused by the token's recipient rule", async () => {
    const interaction = makeInteraction({ canReplyInPrivate: false });
    repositories.instagram.reply.mockRejectedValue(
      new AppError("Fora da regra", ErrorCodes.RECIPIENT_NOT_KNOWN, 403),
    );
    const { onSend } = renderComposer({
      chat: makeChat({ type: "INSTAGRAM", lastInboundAt: null }),
      device: makeInstagramDevice(),
      messagingWindow: { ...CLOSED, state: "never" },
      interactions: [interaction],
    });
    await userEvent.type(field(), "Custa 10{Enter}");
    await waitFor(() =>
      expect(repositories.instagram.reply).toHaveBeenCalledTimes(1),
    );
    expect(field()).toHaveValue("Custa 10");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("closes an Instagram chat with nothing left to answer", () => {
    renderComposer({
      chat: makeChat({ type: "INSTAGRAM", lastInboundAt: null }),
      device: makeInstagramDevice(),
      messagingWindow: { ...CLOSED, state: "never" },
      interactions: [
        makeInteraction({ canReplyInPublic: false, canReplyInPrivate: false }),
      ],
    });
    expect(
      screen.getByText(/só tem comentários e menções/),
    ).toBeInTheDocument();
  });

  describe("answering a message", () => {
    const QUOTE = {
      messageId: "m1",
      waMessageId: "WA1",
      author: "Ana",
      text: "Qual o preço?",
      fromMe: false,
    };

    it("shows who is answered, and the first message sent quotes it", async () => {
      const onQuoteClear = vi.fn();
      const { onSend } = renderComposer({ quote: QUOTE, onQuoteClear });
      const chip = screen.getByText("Respondendo a Ana");
      expect(chip).toBeInTheDocument();
      expect(screen.getByText("Qual o preço?")).toBeInTheDocument();

      await userEvent.type(field(), "R$ 10{Enter}");
      expect(onSend).toHaveBeenCalledWith(
        {
          kind: "channel",
          message: { type: "text", text: "R$ 10" },
          replyToMessageId: "m1",
        },
        { type: "text", content: { text: "R$ 10", quotedWaMessageId: "WA1" } },
        null,
      );
      expect(onQuoteClear).toHaveBeenCalledTimes(1);
    });

    it("is cancelled by its button or by Esc in the field", async () => {
      const onQuoteClear = vi.fn();
      renderComposer({ quote: { ...QUOTE, fromMe: true }, onQuoteClear });
      expect(screen.getByText("Respondendo a você")).toBeInTheDocument();
      await userEvent.click(
        screen.getByRole("button", { name: "Cancelar resposta" }),
      );
      expect(onQuoteClear).toHaveBeenCalledTimes(1);
      // The chip is gone: the focus goes back to the field.
      expect(field()).toHaveFocus();

      await userEvent.type(field(), "oi{Escape}");
      expect(onQuoteClear).toHaveBeenCalledTimes(2);
      expect(field()).toHaveValue("oi");
    });

    it("is not quoted by an answer to a comment", () => {
      const interaction = makeInteraction({ id: "i1" });
      renderComposer({
        chat: makeChat({ type: "INSTAGRAM" }),
        device: makeInstagramDevice(),
        interactions: [interaction],
        replyTarget: { interactionId: "i1", kind: "PUBLIC" },
        quote: QUOTE,
      });
      expect(screen.queryByText("Respondendo a Ana")).not.toBeInTheDocument();
    });
  });
});
