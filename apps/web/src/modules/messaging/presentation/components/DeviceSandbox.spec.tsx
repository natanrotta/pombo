import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import {
  makeChat,
  makeInstagramDevice,
  makeOfficialDevice,
  makeTemplate,
  makeWhatsAppDevice,
} from "@/test/factories";
import { renderWithProviders } from "@/test/render";
import type {
  MessageStatus,
  SentMessage,
} from "@/modules/messaging/domain/entities/Message";

const { messaging, official, conversations, devices, templates } = vi.hoisted(
  () => ({
    messaging: { send: vi.fn(), getSent: vi.fn(), uploadMedia: vi.fn() },
    official: { send: vi.fn() },
    conversations: { listInbox: vi.fn() },
    devices: { listGroups: vi.fn() },
    templates: { list: vi.fn() },
  }),
);
vi.mock("@/core/di/repositories", () => ({
  repositories: { messaging, official, conversations, devices, templates },
}));
vi.mock("@/shared/hooks/useNotify", () => ({
  useNotify: () => ({
    showSuccess: vi.fn(),
    showError: vi.fn(),
    showInfo: vi.fn(),
    showWarning: vi.fn(),
  }),
}));

const { DeviceSandbox } = await import("./DeviceSandbox");
const { MAX_PREVIEW_ITEMS } =
  await import("@/modules/messaging/presentation/hooks/useSandbox");

const GREETING = "Olá! Esta é uma mensagem de teste do Pingo. 🐧";

const sentAs = (status: MessageStatus, messageId = "m1"): SentMessage => ({
  messageId,
  storedMessageId: messageId,
  chatId: "c1",
  status,
  failureReason: status === "FAILED" ? "not_on_whatsapp" : null,
  error: null,
  createdAt: "2026-12-02T10:00:00.000Z",
  updatedAt: "2026-12-02T10:00:00.000Z",
});

/** A promise the test settles by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** The kinds of message are a select: one option each. */
const typeSelect = () =>
  screen.getByRole("combobox", { name: "Tipo de envio" });
const typeNames = () =>
  within(typeSelect())
    .getAllByRole("option")
    .map((option) => option.textContent);
const chooseType = (label: string) =>
  userEvent.selectOptions(
    typeSelect(),
    within(typeSelect()).getByRole("option", { name: label }),
  );
const sendButton = () => screen.getByRole("button", { name: "Enviar teste" });
const typePhone = (value = "48999999999") =>
  userEvent.type(screen.getByLabelText("Destino"), value);
const setCount = async (value: number) => {
  const count = screen.getByLabelText("Quantidade");
  await userEvent.clear(count);
  await userEvent.type(count, String(value));
};
const ticks = () =>
  [...document.querySelectorAll("[data-tick]")].map((tick) =>
    tick.getAttribute("data-tick"),
  );

beforeAll(() => {
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
});
afterAll(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  messaging.getSent.mockImplementation((_device: string, id: string) =>
    Promise.resolve(sentAs("SERVER_ACK", id)),
  );
});

describe("the kinds of message", () => {
  it("are what each channel sends", () => {
    const { unmount } = renderWithProviders(
      <DeviceSandbox device={makeWhatsAppDevice()} />,
    );
    expect(typeNames()).toEqual([
      "Texto",
      "Imagem",
      "Áudio",
      "Vídeo",
      "Documento",
      "Figurinha",
      "GIF",
      "Local",
      "Contato",
    ]);
    unmount();

    renderWithProviders(<DeviceSandbox device={makeInstagramDevice()} />);
    expect(typeNames()).toEqual([
      "Texto",
      "Imagem",
      "Áudio",
      "Vídeo",
      "Documento",
      "GIF",
      "Botões",
      "Link",
      "Coração",
    ]);
  });

  it("change the form to the chosen kind", async () => {
    renderWithProviders(<DeviceSandbox device={makeOfficialDevice()} />);
    expect(typeNames()).toContain("Modelo");

    await chooseType("Lista");

    expect(typeSelect()).toHaveDisplayValue("Lista");
    expect(screen.getByLabelText("Texto do botão")).toBeInTheDocument();
    expect(screen.getByLabelText("Título da seção")).toBeInTheDocument();
  });
  describe("a template chosen by a link", () => {
    const LINK = "/devices/o1?tab=sandbox&template=t1";
    beforeEach(() => {
      templates.list.mockResolvedValue({
        templates: [makeTemplate()],
        sync: null,
      });
    });
    const renderLinked = (device = makeOfficialDevice()) =>
      renderWithProviders(<DeviceSandbox device={device} />, {
        initialEntries: [
          {
            pathname: "/devices/o1",
            search: "?tab=sandbox&template=t1",
            state: { templateVariables: { "body.1": "Bia" } },
          },
        ],
      });

    it("opens on it, filled in with what was typed there", async () => {
      renderLinked();
      expect(typeSelect()).toHaveDisplayValue("Modelo");
      expect(
        await screen.findByRole("textbox", { name: "Texto: 1" }),
      ).toHaveValue("Bia");
      expect(templates.list).toHaveBeenCalledWith("o1", expect.anything());

      await userEvent.click(
        screen.getByRole("button", { name: "Usar modelo" }),
      );
      await waitFor(() =>
        expect(
          screen.getAllByText("Oi Bia, seu pedido saiu."),
        ).not.toHaveLength(0),
      );
    });

    it("starts as usual on a channel without templates", () => {
      renderWithProviders(<DeviceSandbox device={makeWhatsAppDevice()} />, {
        initialEntries: [LINK],
      });
      expect(typeSelect()).toHaveDisplayValue("Texto");
      expect(templates.list).not.toHaveBeenCalled();
    });
  });
});

describe("a send", () => {
  it("shows the message on the phone, following its status", async () => {
    const status = deferred<SentMessage>();
    messaging.send.mockResolvedValue({
      messageId: "m1",
      status: "PENDING",
      chatId: null,
      recipient: null,
    });
    messaging.getSent.mockReturnValue(status.promise);
    renderWithProviders(<DeviceSandbox device={makeWhatsAppDevice()} />);
    expect(screen.getByText("Nenhum envio ainda.")).toBeInTheDocument();

    await typePhone();
    await userEvent.click(sendButton());

    await waitFor(() =>
      expect(messaging.send).toHaveBeenCalledWith(
        "d1",
        {
          to: { phone: "5548999999999" },
          message: { type: "text", text: GREETING },
        },
        expect.any(String),
      ),
    );
    const wall = screen.getByRole("log", { name: "Prévia do envio" });
    expect(await within(wall).findByText(GREETING)).toBeInTheDocument();
    expect(ticks()).toEqual(["pending"]);
    expect(screen.getByText("1 na fila · 0 entregues")).toBeInTheDocument();

    status.resolve(sentAs("READ"));
    await waitFor(() => expect(ticks()).toEqual(["read"]));
    expect(screen.getByText("0 na fila · 1 entregues")).toBeInTheDocument();
  });

  it("numbers a burst and sends each one with its own key", async () => {
    messaging.send.mockImplementation(async () => ({
      messageId: `m${messaging.send.mock.calls.length}`,
      status: "PENDING",
      chatId: null,
      recipient: null,
    }));
    renderWithProviders(<DeviceSandbox device={makeWhatsAppDevice()} />);
    await typePhone();
    const count = screen.getByLabelText("Quantidade");
    await userEvent.clear(count);
    await userEvent.type(count, "3");
    await userEvent.click(sendButton());

    await waitFor(() => expect(messaging.send).toHaveBeenCalledTimes(3));
    const texts = messaging.send.mock.calls.map(
      ([, input]) => (input as { message: { text: string } }).message.text,
    );
    expect(texts).toEqual([
      `${GREETING} (1/3)`,
      `${GREETING} (2/3)`,
      `${GREETING} (3/3)`,
    ]);
    const keys = new Set(messaging.send.mock.calls.map(([, , key]) => key));
    expect(keys.size).toBe(3);
  });

  it("runs one burst at a time, and stops when the Sandbox leaves", async () => {
    const first = deferred<{ messageId: string; status: MessageStatus }>();
    messaging.send.mockReturnValue(first.promise);
    const { unmount } = renderWithProviders(
      <DeviceSandbox device={makeWhatsAppDevice()} />,
    );
    await typePhone();
    const count = screen.getByLabelText("Quantidade");
    await userEvent.clear(count);
    await userEvent.type(count, "3");

    // Two submits before React re-renders.
    const form = sendButton().closest("form") as HTMLFormElement;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(messaging.send).toHaveBeenCalledTimes(1));

    unmount();
    first.resolve({ messageId: "m1", status: "PENDING" });
    await first.promise;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(messaging.send).toHaveBeenCalledTimes(1);
  });

  it("stops a burst at the first refusal", async () => {
    messaging.send
      .mockResolvedValueOnce({ messageId: "m1", status: "PENDING" })
      .mockRejectedValueOnce(
        new AppError("Fora da janela.", ErrorCodes.WINDOW_CLOSED, 422),
      )
      .mockResolvedValue({ messageId: "m3", status: "PENDING" });
    renderWithProviders(<DeviceSandbox device={makeWhatsAppDevice()} />);
    await typePhone();
    await setCount(3);
    await userEvent.click(sendButton());

    expect(
      await screen.findByText("Fora da janela de 24 horas"),
    ).toBeInTheDocument();
    expect(messaging.send).toHaveBeenCalledTimes(2);
    expect(ticks()).toHaveLength(1);
  });

  it("keeps the newest sends on the phone, and follows only those", async () => {
    messaging.send.mockImplementation(async () => ({
      messageId: `m${messaging.send.mock.calls.length}`,
      status: "PENDING",
    }));
    renderWithProviders(<DeviceSandbox device={makeWhatsAppDevice()} />);
    await typePhone();
    await setCount(10);
    for (const total of [10, 20, 25]) {
      if (total === 25) await setCount(5);
      await userEvent.click(sendButton());
      await waitFor(() => expect(messaging.send).toHaveBeenCalledTimes(total));
    }

    await waitFor(() => expect(ticks()).toHaveLength(MAX_PREVIEW_ITEMS));
    const wall = screen.getByRole("log", { name: "Prévia do envio" });
    // The first five of the first burst left; the second burst is all there.
    expect(within(wall).getAllByText(`${GREETING} (1/10)`)).toHaveLength(1);
    expect(within(wall).getAllByText(`${GREETING} (6/10)`)).toHaveLength(2);
    messaging.getSent.mockClear();
    const asked = () => messaging.getSent.mock.calls.map(([, id]) => id);
    await waitFor(() => expect(asked()).toContain("m25"), { timeout: 3_000 });
    expect(asked()).not.toContain("m1");
  });

  it("is not sent with what the form misses", async () => {
    renderWithProviders(<DeviceSandbox device={makeWhatsAppDevice()} />);
    await typePhone("123");
    await userEvent.click(sendButton());

    expect(
      await screen.findByText("Informe um número com DDD."),
    ).toBeInTheDocument();
    expect(messaging.send).not.toHaveBeenCalled();
  });

  it("says why a failed message failed", async () => {
    messaging.send.mockResolvedValue({
      messageId: "m1",
      status: "PENDING",
      chatId: null,
      recipient: null,
    });
    messaging.getSent.mockResolvedValue(sentAs("FAILED"));
    renderWithProviders(<DeviceSandbox device={makeWhatsAppDevice()} />);
    await typePhone();
    await userEvent.click(sendButton());

    expect(
      await screen.findByText(/· Este número não tem WhatsApp$/),
    ).toBeInTheDocument();
    expect(ticks()).toEqual(["failed"]);
  });
});

describe("a send that Meta did not take", () => {
  it.each([
    ["refused", ErrorCodes.META_REQUEST_FAILED, 422],
    ["did not answer", ErrorCodes.META_UNAVAILABLE, 503],
  ])(
    "(%s) shows as the failed message the API stored, with its reason, and stops the burst",
    async (_what, code, status) => {
      const error = {
        reason: "recipient_blocked" as const,
        code: 131026,
        details: null,
        action: null,
      };
      messaging.send.mockRejectedValue(
        new AppError("A Meta recusou.", code, status, {
          messageId: "m1",
          chatId: "c1",
          error,
        }),
      );
      messaging.getSent.mockResolvedValue({
        ...sentAs("FAILED"),
        failureReason: null,
        error,
      });
      renderWithProviders(<DeviceSandbox device={makeOfficialDevice()} />);
      await typePhone();
      await setCount(2);
      await userEvent.click(sendButton());

      expect(
        await screen.findByText(/Este contato bloqueou o seu número\.$/),
      ).toBeInTheDocument();
      expect(ticks()).toEqual(["failed"]);
      // Asked once: the same key would only answer the same.
      expect(messaging.send).toHaveBeenCalledTimes(1);
      // Followed by the id of the stored message.
      await waitFor(() =>
        expect(messaging.getSent).toHaveBeenCalledWith(
          "o1",
          "m1",
          expect.anything(),
        ),
      );
      expect(screen.queryByText("A Meta recusou.")).not.toBeInTheDocument();
    },
  );
});

describe("a send with no answer", () => {
  const noAnswer = () => new AppError("Sem conexão", "NETWORK_ERROR", 0);
  const keys = () => messaging.send.mock.calls.map(([, , key]) => key);
  const texts = () =>
    messaging.send.mock.calls.map(
      ([, input]) => (input as { message: { text: string } }).message.text,
    );

  it("keeps its request, and checks it with the same key", async () => {
    messaging.send
      // The send and its one retry.
      .mockRejectedValueOnce(noAnswer())
      .mockRejectedValueOnce(noAnswer())
      .mockResolvedValue({ messageId: "m1", status: "PENDING" });
    renderWithProviders(<DeviceSandbox device={makeWhatsAppDevice()} />);
    await typePhone();
    await userEvent.click(sendButton());

    expect(
      await screen.findByText("Sem resposta do servidor", undefined, {
        timeout: 3_000,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Sem resposta: pode ter sido enviada"),
    ).toBeInTheDocument();
    expect(ticks()).toEqual(["pending"]);

    await userEvent.click(sendButton());
    await waitFor(() => expect(messaging.send).toHaveBeenCalledTimes(3));
    const [first, retry, check] = messaging.send.mock.calls;
    expect(check).toEqual(first);
    expect(retry).toEqual(first);
    await waitFor(() =>
      expect(screen.queryByText("Sem resposta do servidor")).toBeNull(),
    );
    expect(ticks()).toHaveLength(1);

    // Known now: the same content is another message.
    await userEvent.click(sendButton());
    await waitFor(() => expect(messaging.send).toHaveBeenCalledTimes(4));
    expect(new Set(keys()).size).toBe(2);
  });

  it("is a new send once the content changes", async () => {
    messaging.send
      .mockRejectedValueOnce(noAnswer())
      .mockRejectedValueOnce(noAnswer())
      .mockResolvedValue({ messageId: "m2", status: "PENDING" });
    renderWithProviders(<DeviceSandbox device={makeWhatsAppDevice()} />);
    await typePhone();
    await userEvent.click(sendButton());
    await screen.findByText("Sem resposta do servidor", undefined, {
      timeout: 3_000,
    });

    await userEvent.type(screen.getByLabelText(/Mensagem/), "!");
    await userEvent.click(sendButton());
    await waitFor(() => expect(messaging.send).toHaveBeenCalledTimes(3));
    expect(keys()[2]).not.toBe(keys()[0]);
    // The first one still may have gone.
    expect(screen.getByText("Sem resposta do servidor")).toBeInTheDocument();
  });

  it("a burst goes on from it, and repeats nothing that was sent", async () => {
    messaging.send
      .mockResolvedValueOnce({ messageId: "m1", status: "PENDING" })
      .mockRejectedValueOnce(noAnswer())
      .mockRejectedValueOnce(noAnswer())
      .mockResolvedValueOnce({ messageId: "m2", status: "PENDING" })
      .mockResolvedValueOnce({ messageId: "m3", status: "PENDING" });
    renderWithProviders(<DeviceSandbox device={makeWhatsAppDevice()} />);
    await typePhone();
    await setCount(3);
    await userEvent.click(sendButton());
    await screen.findByText("Sem resposta do servidor", undefined, {
      timeout: 3_000,
    });
    expect(messaging.send).toHaveBeenCalledTimes(3);

    await userEvent.click(sendButton());
    await waitFor(() => expect(messaging.send).toHaveBeenCalledTimes(5));
    expect(texts()).toEqual([
      `${GREETING} (1/3)`,
      `${GREETING} (2/3)`,
      `${GREETING} (2/3)`,
      `${GREETING} (2/3)`,
      `${GREETING} (3/3)`,
    ]);
    expect(keys()[3]).toBe(keys()[1]);
    await waitFor(() => expect(ticks()).toHaveLength(3));
  });

  it("is gone once a refusal proves it was not sent", async () => {
    messaging.send
      .mockRejectedValueOnce(noAnswer())
      .mockRejectedValueOnce(noAnswer())
      .mockRejectedValueOnce(
        new AppError("Fora da janela.", ErrorCodes.WINDOW_CLOSED, 422),
      );
    renderWithProviders(<DeviceSandbox device={makeWhatsAppDevice()} />);
    await typePhone();
    await userEvent.click(sendButton());
    await screen.findByText("Sem resposta do servidor", undefined, {
      timeout: 3_000,
    });

    await userEvent.click(sendButton());
    expect(
      await screen.findByText("Fora da janela de 24 horas"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Sem resposta do servidor")).toBeNull();
    expect(ticks()).toEqual([]);
  });
});

describe("a refusal", () => {
  it.each([
    [ErrorCodes.WINDOW_CLOSED, "Fora da janela de 24 horas"],
    [ErrorCodes.FIRST_CONTACT_LIMIT, "Limite de novos contatos"],
    ["SOMETHING_NEW", "O envio foi recusado"],
  ])("%s is worded, with the API's reason", async (code, title) => {
    messaging.send.mockRejectedValue(
      new AppError("O motivo, na língua da pessoa.", code, 422),
    );
    renderWithProviders(<DeviceSandbox device={makeWhatsAppDevice()} />);
    await typePhone();
    await userEvent.click(sendButton());

    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(
      screen.getByText("O motivo, na língua da pessoa."),
    ).toBeInTheDocument();
  });

  it("pins a number without WhatsApp on its field", async () => {
    messaging.send.mockRejectedValue(
      new AppError("Sem WhatsApp", ErrorCodes.NUMBER_NOT_ON_WHATSAPP, 422),
    );
    renderWithProviders(<DeviceSandbox device={makeWhatsAppDevice()} />);
    await typePhone();
    await userEvent.click(sendButton());

    expect(
      await screen.findByText("Este número não está no WhatsApp."),
    ).toBeInTheDocument();
  });

  it("never pins a number without WhatsApp on a group send", async () => {
    devices.listGroups.mockResolvedValue([
      { jid: "120363000000000001@g.us", name: "Equipe" },
    ]);
    messaging.send.mockRejectedValue(
      new AppError("Sem WhatsApp", ErrorCodes.NUMBER_NOT_ON_WHATSAPP, 422),
    );
    renderWithProviders(<DeviceSandbox device={makeWhatsAppDevice()} />);
    await userEvent.click(screen.getByRole("radio", { name: "Grupo" }));
    const group = await screen.findByLabelText("Grupo de destino");
    await screen.findByRole("option", { name: "Equipe" });
    await userEvent.selectOptions(group, "120363000000000001@g.us");
    await userEvent.click(sendButton());

    expect(await screen.findByText("Número sem WhatsApp")).toBeInTheDocument();
    expect(
      screen.queryByText("Este número não está no WhatsApp."),
    ).not.toBeInTheDocument();
  });

  it.each([
    [ErrorCodes.FIRST_CONTACT_LIMIT, "Limite de novos contatos"],
    [ErrorCodes.OUTREACH_PAUSED, "Envios a novos contatos pausados"],
    [ErrorCodes.UPLOAD_QUOTA_EXCEEDED, "Cota de arquivos esgotada"],
  ])("%s is a 429 that only says why", async (code, title) => {
    messaging.send.mockRejectedValue(new AppError("O motivo.", code, 429));
    renderWithProviders(<DeviceSandbox device={makeWhatsAppDevice()} />);
    await typePhone();
    await userEvent.click(sendButton());

    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.queryByText(/Dá para enviar de novo/)).toBeNull();
    expect(sendButton()).toBeEnabled();
  });

  it("of the rate limit counts down, and holds the button meanwhile", async () => {
    messaging.send.mockRejectedValue(
      new AppError("Calma", ErrorCodes.RATE_LIMIT, 429, { retryAfter: 30 }),
    );
    renderWithProviders(<DeviceSandbox device={makeWhatsAppDevice()} />);
    await typePhone();
    await userEvent.click(sendButton());

    expect(
      await screen.findByText("Dá para enviar de novo em 30 segundos."),
    ).toBeInTheDocument();
    expect(screen.getByText("Muitos envios seguidos")).toBeInTheDocument();
    expect(sendButton()).toBeDisabled();
  });
});

it("holds the send of an offline device, and says why", () => {
  renderWithProviders(
    <DeviceSandbox device={makeWhatsAppDevice({ status: "DISCONNECTED" })} />,
  );

  expect(
    screen.getByText("Vendas está offline. Conecte o dispositivo para enviar."),
  ).toBeInTheDocument();
  expect(sendButton()).toBeDisabled();
});

describe("a file", () => {
  const chooseFile = (file: File) =>
    userEvent.upload(screen.getByLabelText("Escolher figurinha"), file, {
      applyAccept: false,
    });

  it("is checked against the channel before it goes up", async () => {
    renderWithProviders(<DeviceSandbox device={makeWhatsAppDevice()} />);
    await chooseType("Figurinha");
    expect(screen.getByText("WEBP, até 500 KB")).toBeInTheDocument();

    await chooseFile(new File(["x"], "foto.png", { type: "image/png" }));
    expect(
      screen.getByText("Este canal não envia este tipo de arquivo assim."),
    ).toBeInTheDocument();

    await chooseFile(
      new File([new Uint8Array(600 * 1024)], "grande.webp", {
        type: "image/webp",
      }),
    );
    expect(screen.getByText("O arquivo passa de 500 KB.")).toBeInTheDocument();
    expect(messaging.uploadMedia).not.toHaveBeenCalled();
  });

  it("is uploaded once and named by the send", async () => {
    messaging.uploadMedia.mockResolvedValue({
      id: "u1",
      kind: "sticker",
      mimeType: "image/webp",
      sizeBytes: 1,
      fileName: "oi.webp",
      usableUntil: "2026-12-03T10:00:00.000Z",
    });
    messaging.send.mockResolvedValue({
      messageId: "m1",
      status: "PENDING",
      chatId: null,
      recipient: null,
    });
    renderWithProviders(<DeviceSandbox device={makeWhatsAppDevice()} />);
    await chooseType("Figurinha");
    await typePhone();

    await userEvent.click(sendButton());
    expect(await screen.findByText("Escolha um arquivo.")).toBeInTheDocument();

    await chooseFile(new File(["x"], "oi.webp", { type: "image/webp" }));
    expect(await screen.findByText("oi.webp")).toBeInTheDocument();
    expect(messaging.uploadMedia).toHaveBeenCalledWith(
      expect.any(File),
      "image/webp",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    await userEvent.click(sendButton());

    await waitFor(() =>
      expect(messaging.send).toHaveBeenCalledWith(
        "d1",
        {
          to: { phone: "5548999999999" },
          message: { type: "sticker", media: { id: "u1" } },
        },
        expect.any(String),
      ),
    );
  });
});

describe("the recipient", () => {
  it("of a QR number can be one of its groups", async () => {
    devices.listGroups.mockResolvedValue([
      { jid: "120363000000000001@g.us", name: "Equipe" },
    ]);
    messaging.send.mockResolvedValue({
      messageId: "m1",
      status: "PENDING",
      chatId: null,
      recipient: null,
    });
    renderWithProviders(<DeviceSandbox device={makeWhatsAppDevice()} />);
    await userEvent.click(screen.getByRole("radio", { name: "Grupo" }));
    const group = await screen.findByLabelText("Grupo de destino");
    await screen.findByRole("option", { name: "Equipe" });
    await userEvent.selectOptions(group, "120363000000000001@g.us");
    await userEvent.click(sendButton());

    await waitFor(() =>
      expect(messaging.send).toHaveBeenCalledWith(
        "d1",
        expect.objectContaining({
          to: { chatJid: "120363000000000001@g.us" },
        }),
        expect.any(String),
      ),
    );
  });

  it("of Instagram is one of its conversations", async () => {
    conversations.listInbox.mockResolvedValue({
      chats: [
        makeChat({
          id: "c1",
          type: "INSTAGRAM",
          name: "Ana",
          username: "ana.souza",
        }),
      ],
      nextCursor: null,
      serverTime: "2026-01-01T00:00:00.000Z",
    });
    messaging.send.mockResolvedValue({
      messageId: "m1",
      status: "PENDING",
      chatId: "c1",
      recipient: null,
    });
    renderWithProviders(<DeviceSandbox device={makeInstagramDevice()} />);
    const chat = screen.getByLabelText("Conversa");
    await screen.findByRole("option", { name: "Ana · @ana.souza" });
    await userEvent.selectOptions(chat, "c1");
    await chooseType("Coração");
    await userEvent.click(sendButton());

    await waitFor(() =>
      expect(messaging.send).toHaveBeenCalledWith(
        "i1",
        { to: { chatId: "c1" }, message: { type: "heart" } },
        expect.any(String),
      ),
    );
    expect(conversations.listInbox).toHaveBeenCalledWith(
      {
        tab: "all",
        deviceIds: ["i1"],
        channel: null,
        search: "",
        from: null,
        to: null,
      },
      null,
      expect.any(AbortSignal),
      100,
    );
  });
});
