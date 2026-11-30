import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import {
  makeChat,
  makeMessage,
  makeOfficialDevice,
  makeTemplate,
  makeWhatsAppDevice,
} from "@/test/factories";
import { renderWithProviders } from "@/test/render";
import type {
  Chat,
  ChatMessage,
} from "@/modules/conversations/domain/entities/Conversation";
import type { OfficialDevice } from "@/modules/devices";

const repositories = vi.hoisted(() => ({
  conversations: {
    listMessages: vi.fn(),
    markRead: vi.fn(),
    downloadMedia: vi.fn(),
  },
  official: { send: vi.fn(), uploadMedia: vi.fn() },
  templates: { list: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({ repositories }));

const { ChatThread } = await import("./ChatThread");

const { conversations, official, templates } = repositories;

const noAnswer = new AppError("Sem conexão", "NETWORK_ERROR", 0);
const HOUR = 3_600_000;
const fromNow = (ms: number) => new Date(Date.now() + ms).toISOString();

const chat = makeChat({
  type: "WHATSAPP_OFFICIAL",
  deviceId: "o1",
  jid: null,
});
const message = (overrides: Partial<ChatMessage> = {}) =>
  makeMessage({ chatJid: null, ...overrides });
/** What the API stores as soon as it accepts a send. */
const stored = (id: string, text: string) =>
  message({ id, fromMe: true, status: "PENDING", content: { text } });

const page = (
  messages: ChatMessage[],
  windowClosesAt: string | null = fromNow(5 * HOUR),
) => ({ messages, nextBefore: null, windowClosesAt, serverTime: fromNow(0) });
const load = (...args: Parameters<typeof page>) =>
  conversations.listMessages.mockResolvedValue(page(...args));

const render = ({
  device,
  ...props
}: {
  device?: Partial<OfficialDevice>;
  chat?: Chat;
  chatUpdatedAt?: number;
} = {}) =>
  renderWithProviders(
    <ChatThread
      device={makeOfficialDevice(device)}
      chat={chat}
      chatUpdatedAt={0}
      onBack={() => undefined}
      {...props}
    />,
  );
const input = () => screen.getByRole("textbox", { name: "Responder" });
const log = () => within(screen.getByRole("log"));
const attach = (name: string, type: string) =>
  userEvent.upload(
    document.querySelector<HTMLInputElement>('input[type="file"]')!,
    new File(["x"], name, { type }),
  );

beforeEach(() => {
  vi.resetAllMocks();
  load([message()]);
  official.send.mockResolvedValue({
    messageId: "sent-1",
    chatId: "c1",
    status: "PENDING",
  });
  templates.list.mockResolvedValue({ templates: [makeTemplate()], sync: null });
});

describe("the 24 h window", () => {
  it("shows the time left, and can send", async () => {
    render();
    expect(await screen.findByRole("timer")).toHaveTextContent(
      "Janela aberta: faltam 4h 59min",
    );
    expect(input()).toBeEnabled();
  });

  it("closed, only a template can be sent", async () => {
    load([message()], fromNow(-HOUR));
    render();
    expect(
      await screen.findByText(/A janela de 24h fechou/),
    ).toBeInTheDocument();
    expect(input()).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Anexar arquivo" }),
    ).toBeDisabled();

    const [inBar] = screen.getAllByRole("button", { name: "Escolher modelo" });
    await userEvent.click(inBar);
    await userEvent.click(
      await screen.findByRole("button", { name: /pedido_enviado/ }),
    );
    await userEvent.type(
      await screen.findByRole("textbox", { name: "Texto: 1" }),
      "Ana",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Enviar modelo" }),
    );
    await waitFor(() =>
      expect(official.send).toHaveBeenCalledWith(
        "o1",
        {
          to: { chatId: "c1" },
          message: {
            type: "template",
            templateId: "t1",
            variables: { "body.1": "Ana" },
          },
        },
        expect.any(String),
      ),
    );
  });

  it("says when the person never wrote", async () => {
    load([], null);
    render();
    expect(await screen.findByText(/ainda não escreveu/)).toBeInTheDocument();
  });

  it("believes what was loaded last, even when it closes the window", async () => {
    const open = { ...chat, windowClosesAt: fromNow(HOUR * 2) };
    load([message()], fromNow(-HOUR));
    const { unmount } = render({
      chat: open,
      chatUpdatedAt: Date.now() - HOUR,
    });
    await screen.findByText(/A janela de 24h fechou/);
    unmount();

    render({ chat: open, chatUpdatedAt: Date.now() + HOUR });
    await screen.findByText("oi");
    expect(screen.getByRole("timer")).toHaveTextContent("1h 59min");
  });

  it("a device that cannot send blocks the templates too", async () => {
    render({ device: { status: "BLOCKED" } });
    expect(
      await screen.findByText(/não pode enviar agora/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Escolher modelo" }),
    ).toBeDisabled();
  });
});

describe("a reply", () => {
  it("shows up at once, and then is the stored message, never twice", async () => {
    let accept = (_: unknown) => {};
    official.send.mockReturnValue(
      new Promise((resolve) => {
        accept = resolve;
      }),
    );
    render();
    await screen.findByText("oi");
    const loads = conversations.listMessages.mock.calls.length;
    await userEvent.type(input(), "tudo bem{Enter}");
    expect(log().getByText("tudo bem")).toBeInTheDocument();
    expect(log().getByRole("img", { name: "Pendente" })).toBeInTheDocument();
    expect(input()).toHaveValue("");
    await waitFor(() => expect(official.send).toHaveBeenCalled());
    // Already stored, but its id is not known yet.
    load([stored("sent-1", "tudo bem"), message()]);
    expect(conversations.listMessages).toHaveBeenCalledTimes(loads);

    accept({ messageId: "sent-1", chatId: "c1", status: "PENDING" });
    await waitFor(() =>
      expect(
        document.querySelector('[data-cy="pending-reply"]'),
      ).not.toBeInTheDocument(),
    );
    expect(log().getAllByText("tudo bem")).toHaveLength(1);
  });

  it("ignores a load that was on its way when it was sent", async () => {
    let answer = (_: unknown) => {};
    conversations.listMessages.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    official.send.mockReturnValue(new Promise(() => undefined));
    // Only the list knows the window so far.
    render({ chat: { ...chat, windowClosesAt: fromNow(HOUR) } });
    await userEvent.type(input(), "tudo bem{Enter}");
    await waitFor(() => expect(official.send).toHaveBeenCalled());
    answer(page([stored("sent-1", "tudo bem"), message()]));
    await Promise.resolve();
    expect(log().getAllByText("tudo bem")).toHaveLength(1);
  });

  it("goes out in the order it was typed, with the same key when tried again", async () => {
    official.send.mockRejectedValueOnce(
      new AppError("Muitas", ErrorCodes.RATE_LIMIT, 429),
    );
    render();
    await screen.findByText("oi");
    await userEvent.type(input(), "primeira{Enter}");
    await userEvent.type(input(), "segunda{Enter}");
    await userEvent.click(
      await screen.findByRole("button", { name: "Tentar de novo" }),
    );
    await waitFor(() => expect(official.send).toHaveBeenCalledTimes(3));

    const calls = official.send.mock.calls.map(([, body, key]) => ({
      text: body.message.text,
      key,
    }));
    expect(calls.map(({ text }) => text)).toEqual([
      "primeira",
      "segunda",
      "primeira",
    ]);
    expect(calls[2].key).toBe(calls[0].key);
    expect(calls[1].key).not.toBe(calls[0].key);
  });

  it("with no answer, tries again by itself with the same key", async () => {
    official.send.mockRejectedValueOnce(noAnswer);
    render();
    await screen.findByText("oi");
    await userEvent.type(input(), "tudo bem{Enter}");
    await waitFor(() => expect(official.send).toHaveBeenCalledTimes(1));
    load([stored("sent-1", "tudo bem"), message()]);
    await waitFor(
      () =>
        expect(
          document.querySelector('[data-cy="pending-reply"]'),
        ).not.toBeInTheDocument(),
      { timeout: 3_000 },
    );
    expect(log().getAllByText("tudo bem")).toHaveLength(1);
    const [first, second] = official.send.mock.calls.map(
      ([, , key]) => key as string,
    );
    expect(second).toBe(first);
  });

  it("that may have been sent never says that it was not, and can be checked", async () => {
    official.send
      .mockRejectedValueOnce(noAnswer)
      .mockRejectedValueOnce(noAnswer)
      // It comes before the key: it does not say that the message is not there.
      .mockRejectedValueOnce(
        new AppError("Muitas", ErrorCodes.RATE_LIMIT, 429),
      );
    render();
    await screen.findByText("oi");
    load([stored("sent-1", "tudo bem"), message()]);
    await userEvent.type(input(), "tudo bem{Enter}");
    const check = () =>
      log().findByRole("button", { name: "Verificar" }, { timeout: 3_000 });

    await userEvent.click(await check());
    await waitFor(() => expect(official.send).toHaveBeenCalledTimes(3));
    const button = await check();
    expect(log().queryByText("Não foi enviada.")).not.toBeInTheDocument();
    expect(
      log().queryByRole("button", { name: "Descartar" }),
    ).not.toBeInTheDocument();
    expect(
      log().getByRole("img", { name: "Sem confirmação" }),
    ).toBeInTheDocument();

    // The same key finds the message that was already there.
    await userEvent.click(button);
    await waitFor(() => expect(log().getAllByText("tudo bem")).toHaveLength(1));
    expect(
      new Set(official.send.mock.calls.map(([, , key]) => key as string)).size,
    ).toBe(1);
  });

  it("refused because the window closed, offers a template or to discard it", async () => {
    official.send.mockRejectedValue(
      new AppError("Fechou", ErrorCodes.WINDOW_CLOSED, 409),
    );
    render();
    await screen.findByText("oi");
    load([message()], fromNow(-1));
    await userEvent.type(input(), "tudo bem{Enter}");

    expect(
      await log().findByText(/Só é possível enviar um modelo/),
    ).toBeInTheDocument();
    expect(
      log().getByRole("button", { name: "Escolher modelo" }),
    ).toBeInTheDocument();
    // The window was loaded again.
    await waitFor(() => expect(input()).toBeDisabled());

    await userEvent.click(log().getByRole("button", { name: "Descartar" }));
    expect(log().queryByText("tudo bem")).not.toBeInTheDocument();
  });
});

describe("a file", () => {
  const media = (type: string, fileName: string) => ({
    mediaId: "media-1",
    type,
    mimeType: "x",
    fileName,
    sizeBytes: 1,
  });
  const sentMessage = () => official.send.mock.lastCall?.[1].message as unknown;

  it("is uploaded first, and the text is its caption", async () => {
    let finish = (_: unknown) => {};
    official.uploadMedia.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    render();
    await screen.findByText("oi");
    await userEvent.type(input(), "a conta");
    await attach("conta.pdf", "application/pdf");
    expect(await screen.findByRole("progressbar")).toBeInTheDocument();
    const sendButton = screen.getByRole("button", { name: "Enviar mensagem" });
    expect(sendButton).toBeDisabled();

    finish(media("document", "conta.pdf"));
    await waitFor(() => expect(sendButton).toBeEnabled());
    await userEvent.click(sendButton);
    await waitFor(() =>
      expect(sentMessage()).toEqual({
        type: "document",
        media: { mediaId: "media-1" },
        fileName: "conta.pdf",
        caption: "a conta",
      }),
    );
    expect(input()).toHaveValue("");
    expect(log().getByText("conta.pdf")).toBeInTheDocument();
  });

  it("an audio has no caption, and what was typed waits", async () => {
    official.uploadMedia.mockResolvedValue(media("audio", "voz.mp3"));
    render();
    await screen.findByText("oi");
    await userEvent.type(input(), "depois");
    await attach("voz.mp3", "audio/mpeg");
    const sendButton = screen.getByRole("button", { name: "Enviar mensagem" });
    await waitFor(() => expect(sendButton).toBeEnabled());
    expect(input()).toBeDisabled();
    await userEvent.click(sendButton);
    await waitFor(() =>
      expect(sentMessage()).toEqual({
        type: "audio",
        media: { mediaId: "media-1" },
      }),
    );
    expect(input()).toHaveValue("depois");
    expect(input()).toBeEnabled();
  });

  it("can be cancelled", async () => {
    official.uploadMedia.mockReturnValue(new Promise(() => undefined));
    render();
    await screen.findByText("oi");
    await attach("foto.png", "image/png");
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Cancelar o envio do arquivo",
      }),
    );
    expect(screen.queryByText("foto.png")).not.toBeInTheDocument();
    const options = official.uploadMedia.mock.lastCall?.[3];
    expect(options.signal.aborted).toBe(true);
  });
});

describe("a message", () => {
  it("that failed says why, what to do, and the details on request", async () => {
    load([
      message({
        fromMe: true,
        status: "FAILED",
        error: {
          reason: "window_closed",
          code: 131047,
          details: "Re-engagement message",
          action: "choose_template",
        },
      }),
    ]);
    render();
    expect(
      await log().findByText(/A janela de 24h fechou/),
    ).toBeInTheDocument();
    expect(log().getByRole("img", { name: "Falhou" })).toBeInTheDocument();
    expect(log().getByText("Re-engagement message")).not.toBeVisible();
    await userEvent.click(log().getByText("Detalhes técnicos"));
    expect(log().getByText("Código da Meta: 131047")).toBeVisible();

    await userEvent.click(
      log().getByRole("button", { name: "Escolher modelo" }),
    );
    expect(
      await screen.findByRole("button", { name: /pedido_enviado/ }),
    ).toBeInTheDocument();
  });

  it("that arrived broken has only a neutral text", async () => {
    load([
      message({
        type: "unsupported",
        content: {},
        error: {
          reason: "unsupported_type",
          code: 131051,
          details: null,
          action: null,
        },
      }),
    ]);
    render();
    expect(
      await log().findByText("Tipo de mensagem não suportado."),
    ).toBeInTheDocument();
    expect(log().queryByText(/ainda não é compatível/)).not.toBeInTheDocument();
  });

  it("from a template has all of its parts", async () => {
    load([
      message({
        fromMe: true,
        status: "PLAYED",
        type: "template",
        content: {
          text: "Oi Ana",
          template: {
            name: "pedido",
            header: "Pedido 42",
            footer: "Loja",
            buttons: ["Ver"],
          },
        },
      }),
    ]);
    render();
    for (const text of [
      "Modelo: pedido",
      "Pedido 42",
      "Oi Ana",
      "Loja",
      "Ver",
    ]) {
      expect(await log().findByText(text)).toBeInTheDocument();
    }
    expect(log().getByRole("img", { name: "Reproduzida" })).toBeInTheDocument();
  });

  it("uses the routes of its chat for a file and to be marked as read", async () => {
    conversations.markRead.mockResolvedValue({ read: 1 });
    conversations.downloadMedia.mockReturnValue(new Promise(() => undefined));
    load([
      message({
        type: "document",
        content: { media: { fileName: "nota.pdf" } },
      }),
    ]);
    render();
    await userEvent.click(
      await screen.findByRole("button", { name: "nota.pdf" }),
    );
    expect(conversations.downloadMedia).toHaveBeenCalledWith(
      { deviceId: "o1", type: "WHATSAPP_OFFICIAL" },
      "m1",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Marcar como lida" }),
    );
    expect(conversations.markRead).toHaveBeenCalledWith(chat);
  });
});

describe("a conversation that the API does not have any more", () => {
  const gone = new AppError("x", ErrorCodes.CHAT_NOT_FOUND, 404);

  it.each([makeOfficialDevice(), makeWhatsAppDevice()])(
    "says so, with no composer ($type)",
    async (device) => {
      conversations.listMessages.mockRejectedValue(gone);
      const onBack = vi.fn();
      renderWithProviders(
        <ChatThread
          device={device}
          chat={{ ...chat, type: device.type, deviceId: device.id }}
          chatUpdatedAt={0}
          onBack={onBack}
        />,
      );
      expect(
        await screen.findByText("Esta conversa não existe mais"),
      ).toBeInTheDocument();
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
      await userEvent.click(
        screen.getByRole("button", { name: "Voltar para a lista" }),
      );
      expect(onBack).toHaveBeenCalled();
    },
  );
});
