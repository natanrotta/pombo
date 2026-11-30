import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { act, type ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { ErrorCodes } from "@pingo/shared-types";
import i18n from "@/shared/i18n";
import { AppError } from "@/core/errors/AppError";
import { makeOfficialDevice, makeWhatsAppDevice } from "@/test/factories";
import type { Device, WhatsAppDevice } from "@/modules/devices";
import type {
  SandboxSend,
  SendMessageResult,
} from "@/modules/messaging/domain/entities/Message";
import type { SendMessageArgs } from "@/modules/messaging/presentation/hooks/useSendMessage";
import type { UnconfirmedSend } from "@/modules/messaging/presentation/utils/sandboxRows";
import { SAMPLE_MEDIA } from "@/modules/messaging/presentation/utils/sampleMedia";
import {
  INITIAL_SANDBOX_FORM,
  PHONE_NOT_ON_WHATSAPP,
} from "@/modules/messaging/presentation/utils/sandboxForm";

const { sendOfficialMock } = vi.hoisted(() => ({ sendOfficialMock: vi.fn() }));
vi.mock("@/modules/official", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/official")>()),
  useSendOfficialMessage: () => ({ mutateAsync: sendOfficialMock }),
}));

const { sendMock, addRecipientMock, removeRecipientMock, showSuccessMock } =
  vi.hoisted(() => ({
    sendMock: vi.fn<[SendMessageArgs], Promise<SendMessageResult>>(),
    addRecipientMock: vi.fn(),
    removeRecipientMock: vi.fn(),
    showSuccessMock: vi.fn(),
  }));

vi.mock("@/modules/messaging/presentation/hooks/useSendMessage", () => ({
  useSendMessage: () => ({ mutateAsync: sendMock }),
}));

vi.mock("@/modules/messaging/presentation/hooks/useRecentRecipients", () => ({
  useRecentRecipients: () => ({
    recents: ["5511999990001"],
    addRecipient: addRecipientMock,
    removeRecipient: removeRecipientMock,
  }),
}));

vi.mock("@/shared/hooks/useNotify", () => ({
  useNotify: () => ({
    showSuccess: showSuccessMock,
    showError: vi.fn(),
    showInfo: vi.fn(),
    showWarning: vi.fn(),
    showAutoSaved: vi.fn(),
  }),
}));

const { useSandboxComposer } = await import("./useSandboxComposer");

function Wrapper({ children }: { children: ReactNode }) {
  return <I18nextProvider i18n={i18n}>{children}</I18nextProvider>;
}

const makeDevice = (id: string, overrides: Partial<WhatsAppDevice> = {}) =>
  makeWhatsAppDevice({ id, name: `Aparelho ${id}`, ...overrides });

const deviceA = makeDevice("dev-a");
const deviceB = makeDevice("dev-b");
const deviceC = makeDevice("dev-c");

const row = (n: number): SendMessageResult => ({
  messageId: `msg-${n}`,
  status: "PENDING",
  recipient: { jid: "1@lid", phone: null, name: null },
});

const unofficialRow = () => row(1);

/** The same one, in the queue. */
const queued = (n: number): SandboxSend => ({
  messageId: `msg-${n}`,
  status: "PENDING",
  deviceType: "WHATSAPP",
});

const PHONE = "(11) 99999-8888";
const PHONE_DIGITS = "11999998888";

function renderComposer(initialDevices: Device[] = [deviceA, deviceB]) {
  return renderHook(
    ({ devices }: { devices: Device[] }) => useSandboxComposer(devices),
    { wrapper: Wrapper, initialProps: { devices: initialDevices } },
  );
}

type Composer = ReturnType<typeof renderComposer>["result"];

/** Fills a valid text send: phone, text and burst size. */
function fillTextForm(result: Composer, count = 1) {
  act(() => result.current.setField("phone", PHONE));
  act(() => result.current.setField("text", "Olá"));
  act(() => result.current.setField("count", count));
}

function fillGroupForm(result: Composer) {
  act(() => result.current.handleTypeChange("group"));
  act(() => result.current.setField("groupJid", "123-456@g.us"));
  act(() => result.current.setField("text", "Oi grupo"));
}

async function send(result: Composer) {
  await act(async () => {
    await result.current.handleSend();
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const notOnWhatsApp = () =>
  new AppError(
    "Número não está no WhatsApp",
    ErrorCodes.NUMBER_NOT_ON_WHATSAPP,
    422,
  );

describe("useSandboxComposer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("device selection", () => {
    it("defaults to the first connected device", () => {
      const { result } = renderComposer([deviceA, deviceB]);

      expect(result.current.formData.deviceId).toBe("dev-a");
    });

    it("picks the first device once the list lands", () => {
      const { result, rerender } = renderComposer([]);
      expect(result.current.formData.deviceId).toBe("");

      rerender({ devices: [deviceB, deviceA] });

      expect(result.current.formData.deviceId).toBe("dev-b");
    });

    it("keeps a chosen device while it stays connected", () => {
      const { result, rerender } = renderComposer([deviceA, deviceB]);
      act(() => result.current.setField("deviceId", "dev-b"));

      rerender({ devices: [deviceC, deviceB] });

      expect(result.current.formData.deviceId).toBe("dev-b");
    });

    it("re-picks the first device when the chosen one disconnects", () => {
      const { result, rerender } = renderComposer([deviceA, deviceB]);
      act(() => result.current.setField("deviceId", "dev-b"));

      rerender({ devices: [deviceC, deviceA] });

      expect(result.current.formData.deviceId).toBe("dev-c");
    });
  });

  describe("options", () => {
    it("labels devices with their paired number when there is one", () => {
      const paired = makeDevice("dev-p", {
        name: "Comercial",
        identifier: "5511999998888",
      });
      const { result } = renderComposer([
        paired,
        makeDevice("dev-u", { name: "Novo" }),
      ]);

      expect(result.current.deviceOptions).toEqual([
        { value: "dev-p", label: "Comercial · +55 (11) 99999-8888" },
        { value: "dev-u", label: "Novo" },
      ]);
    });

    it("offers every message type with a translated label", () => {
      const { result } = renderComposer();

      expect(result.current.typeOptions).toEqual([
        { value: "text", label: "Texto" },
        { value: "image", label: "Imagem" },
        { value: "audio", label: "Áudio" },
        { value: "video", label: "Vídeo" },
        { value: "document", label: "Documento" },
        { value: "group", label: "Grupo" },
      ]);
    });

    it("exposes the recent recipients and their remover", () => {
      const { result } = renderComposer();

      expect(result.current.recents).toEqual(["5511999990001"]);
      result.current.removeRecipient("5511999990001");
      expect(removeRecipientMock).toHaveBeenCalledWith("5511999990001");
    });
  });

  describe("handleTypeChange", () => {
    it("keeps device, phone and count, and replaces the content with a ready message", () => {
      const { result } = renderComposer();
      act(() => result.current.setField("deviceId", "dev-b"));
      fillTextForm(result, 4);
      act(() => result.current.setField("groupJid", "123@g.us"));
      act(() => result.current.setField("mediaUrl", "https://cdn.test/a.png"));
      act(() => result.current.setField("caption", "Legenda"));
      act(() => result.current.setField("fileName", "a.pdf"));

      act(() => result.current.handleTypeChange("image"));

      expect(result.current.formData).toEqual({
        ...INITIAL_SANDBOX_FORM,
        messageType: "image",
        deviceId: "dev-b",
        phone: PHONE,
        count: 4,
        mediaUrl: SAMPLE_MEDIA.image,
        caption: "Imagem de teste do Pingo 🐧",
      });
    });

    it("clears validation errors from the previous type", () => {
      const { result } = renderComposer();
      act(() => result.current.setField("text", ""));
      act(() => {
        void result.current.handleSend();
      });
      expect(result.current.errors.text).toBe("required");

      act(() => result.current.handleTypeChange("audio"));

      expect(result.current.errors).toEqual({});
    });
  });

  describe("ready messages", () => {
    it("starts with one, so only the number is missing", async () => {
      sendMock.mockResolvedValue(row(1));
      const { result } = renderComposer();
      act(() => result.current.setField("phone", PHONE));

      await send(result);

      expect(sendMock).toHaveBeenCalledWith({
        deviceId: "dev-a",
        type: "text",
        input: {
          phone: PHONE_DIGITS,
          text: "Olá! Esta é uma mensagem de teste do Pingo. 🐧",
        },
      });
    });

    it("knows which one is selected, and none after an edit", () => {
      const { result } = renderComposer();
      expect(result.current.selectedReadyId).toBe("greeting");
      act(() => result.current.applyReadyMessage("long"));
      expect(result.current.selectedReadyId).toBe("long");
      act(() => result.current.setField("text", "outra coisa"));
      expect(result.current.selectedReadyId).toBeNull();

      act(() => result.current.handleTypeChange("image"));
      expect(result.current.selectedReadyId).toBe("withCaption");
      act(() => result.current.applyReadyMessage("noCaption"));
      expect(result.current.selectedReadyId).toBe("noCaption");
    });

    it("replaces the whole content and clears its errors", () => {
      const { result } = renderComposer();
      act(() => result.current.handleTypeChange("document"));
      act(() => result.current.setField("mediaUrl", ""));
      expect(result.current.errors.mediaUrl).toBe("required");

      act(() => result.current.applyReadyMessage("noCaption"));

      expect(result.current.formData).toMatchObject({
        mediaUrl: SAMPLE_MEDIA.document,
        caption: "",
        fileName: "pingo-exemplo.pdf",
      });
      expect(result.current.errors.mediaUrl).toBeUndefined();
    });
  });

  describe("rememberPhone", () => {
    it("remembers a complete number before any send, and no partial one", () => {
      const { result } = renderComposer();
      act(() => result.current.setField("phone", "(11) 9999"));
      act(() => result.current.rememberPhone());
      expect(addRecipientMock).not.toHaveBeenCalled();

      act(() => result.current.setField("phone", PHONE));
      act(() => result.current.rememberPhone());
      expect(addRecipientMock).toHaveBeenCalledWith(PHONE);
      expect(sendMock).not.toHaveBeenCalled();
    });
  });

  describe("handleSend", () => {
    it("validates first and sends nothing when the form is invalid", async () => {
      const { result } = renderComposer();
      act(() => result.current.setField("text", ""));

      await send(result);

      expect(sendMock).not.toHaveBeenCalled();
      expect(result.current.errors).toMatchObject({
        phone: "invalid",
        text: "required",
      });
      expect(result.current.isSending).toBe(false);
      expect(showSuccessMock).not.toHaveBeenCalled();
    });

    it("sends a single message without a burst suffix", async () => {
      sendMock.mockResolvedValue(row(1));
      const { result } = renderComposer();
      fillTextForm(result, 1);

      await send(result);

      expect(sendMock).toHaveBeenCalledTimes(1);
      expect(sendMock).toHaveBeenCalledWith({
        deviceId: "dev-a",
        type: "text",
        input: { phone: PHONE_DIGITS, text: "Olá" },
      });
      expect(result.current.sends).toEqual([queued(1)]);
    });

    it("sends a burst one message at a time, numbering each and revealing rows as they land", async () => {
      const first = deferred<SendMessageResult>();
      const second = deferred<SendMessageResult>();
      const third = deferred<SendMessageResult>();
      sendMock
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise)
        .mockReturnValueOnce(third.promise);
      const { result } = renderComposer();
      fillTextForm(result, 3);

      let sending!: Promise<void>;
      act(() => {
        sending = result.current.handleSend();
      });

      expect(result.current.isSending).toBe(true);
      expect(sendMock).toHaveBeenCalledTimes(1);
      expect(result.current.sends).toEqual([]);

      await act(async () => first.resolve(row(1)));
      expect(sendMock).toHaveBeenCalledTimes(2);
      expect(result.current.sends).toEqual([queued(1)]);

      await act(async () => second.resolve(row(2)));
      expect(sendMock).toHaveBeenCalledTimes(3);
      expect(result.current.sends).toEqual([queued(1), queued(2)]);

      await act(async () => {
        third.resolve(row(3));
        await sending;
      });

      expect(result.current.sends).toEqual([queued(1), queued(2), queued(3)]);
      expect(result.current.isSending).toBe(false);
      expect(sendMock.mock.calls.map(([args]) => args)).toEqual(
        [1, 2, 3].map((i) => ({
          deviceId: "dev-a",
          type: "text",
          input: { phone: PHONE_DIGITS, text: `Olá (${i}/3)` },
        })),
      );
    });

    it("replaces the previous queue when a new send starts", async () => {
      sendMock.mockResolvedValueOnce(row(1)).mockResolvedValueOnce(row(2));
      const { result } = renderComposer();
      fillTextForm(result, 1);
      await send(result);
      expect(result.current.sends).toEqual([queued(1)]);

      await send(result);

      expect(result.current.sends).toEqual([queued(2)]);
    });

    it("stops at the first failure and keeps the rows collected so far", async () => {
      sendMock
        .mockResolvedValueOnce(row(1))
        .mockRejectedValueOnce(
          new AppError("Dispositivo offline", ErrorCodes.DEVICE_OFFLINE, 409),
        )
        .mockResolvedValue(row(3));
      const { result } = renderComposer();
      fillTextForm(result, 3);

      await send(result);

      expect(sendMock).toHaveBeenCalledTimes(2);
      expect(result.current.sends).toEqual([queued(1)]);
      expect(result.current.isSending).toBe(false);
      expect(result.current.errors.phone).toBeUndefined();
    });

    it("pins the not-on-WhatsApp error on the phone field", async () => {
      sendMock.mockRejectedValue(notOnWhatsApp());
      const { result } = renderComposer();
      fillTextForm(result, 2);

      await send(result);

      expect(sendMock).toHaveBeenCalledTimes(1);
      expect(result.current.errors.phone).toBe(PHONE_NOT_ON_WHATSAPP);
      expect(result.current.sends).toEqual([]);
      expect(result.current.isSending).toBe(false);
    });

    it.each([
      [
        "an AppError with another code",
        new AppError("Falha", ErrorCodes.DEVICE_OFFLINE, 409),
      ],
      [
        "a non-AppError carrying the same code",
        Object.assign(new Error("Falha"), {
          code: ErrorCodes.NUMBER_NOT_ON_WHATSAPP,
        }),
      ],
    ])("leaves the phone field clean for %s", async (_label, error) => {
      sendMock.mockRejectedValue(error);
      const { result } = renderComposer();
      fillTextForm(result, 1);

      await send(result);

      expect(result.current.errors.phone).toBeUndefined();
    });

    it("never pins the not-on-WhatsApp error on a group send", async () => {
      sendMock.mockRejectedValue(notOnWhatsApp());
      const { result } = renderComposer();
      fillGroupForm(result);

      await send(result);

      expect(sendMock).toHaveBeenCalledTimes(1);
      expect(result.current.errors.phone).toBeUndefined();
    });

    it("remembers the recipient and confirms the queued total after a successful send", async () => {
      sendMock
        .mockResolvedValueOnce(row(1))
        .mockResolvedValueOnce(row(2))
        .mockResolvedValueOnce(row(3));
      const { result } = renderComposer();
      fillTextForm(result, 3);

      await send(result);

      expect(addRecipientMock).toHaveBeenCalledTimes(1);
      expect(addRecipientMock).toHaveBeenCalledWith(PHONE);
      expect(showSuccessMock).toHaveBeenCalledTimes(1);
      expect(showSuccessMock).toHaveBeenCalledWith(
        "3 mensagem(ns) na fila de envio.",
      );
    });

    it("remembers the recipient and confirms a partial burst", async () => {
      sendMock
        .mockResolvedValueOnce(row(1))
        .mockRejectedValueOnce(
          new AppError("Dispositivo offline", ErrorCodes.DEVICE_OFFLINE, 409),
        );
      const { result } = renderComposer();
      fillTextForm(result, 5);

      await send(result);

      expect(addRecipientMock).toHaveBeenCalledWith(PHONE);
      expect(showSuccessMock).toHaveBeenCalledWith(
        "1 mensagem(ns) na fila de envio.",
      );
    });

    it("neither remembers the recipient nor confirms when nothing was queued", async () => {
      sendMock.mockRejectedValue(notOnWhatsApp());
      const { result } = renderComposer();
      fillTextForm(result, 3);

      await send(result);

      expect(addRecipientMock).not.toHaveBeenCalled();
      expect(showSuccessMock).not.toHaveBeenCalled();
    });

    it("confirms a group send without remembering any recipient", async () => {
      sendMock.mockResolvedValue(row(1));
      const { result } = renderComposer();
      fillGroupForm(result);

      await send(result);

      expect(sendMock).toHaveBeenCalledWith({
        deviceId: "dev-a",
        type: "group",
        input: { groupJid: "123-456@g.us", text: "Oi grupo" },
      });
      expect(addRecipientMock).not.toHaveBeenCalled();
      expect(showSuccessMock).toHaveBeenCalledWith(
        "1 mensagem(ns) na fila de envio.",
      );
    });
  });

  describe("handleReset", () => {
    it("keeps the device, clears the queue and starts over with a ready message", async () => {
      sendMock.mockResolvedValue(row(1));
      const { result } = renderComposer();
      act(() => result.current.setField("deviceId", "dev-b"));
      fillTextForm(result, 1);
      await send(result);
      act(() => result.current.handleTypeChange("video"));
      act(() => result.current.setField("mediaUrl", "https://cdn.test/a.mp4"));
      expect(result.current.sends).toEqual([queued(1)]);

      act(() => result.current.handleReset());

      expect(result.current.formData).toEqual({
        ...INITIAL_SANDBOX_FORM,
        deviceId: "dev-b",
        text: "Olá! Esta é uma mensagem de teste do Pingo. 🐧",
      });
      expect(result.current.sends).toEqual([]);
      expect(result.current.errors).toEqual({});
    });
  });

  describe("official devices", () => {
    const official = makeOfficialDevice({ id: "dev-o" });

    it("offers only what they can send, and says which one is official", () => {
      const { result } = renderComposer([official, deviceA]);

      expect(result.current.formData.deviceType).toBe("WHATSAPP_OFFICIAL");
      expect(result.current.typeOptions.map(({ value }) => value)).toEqual([
        "text",
        "image",
        "audio",
        "document",
        "template",
      ]);
      expect(result.current.deviceOptions[0].label).toContain("API oficial");
      expect(result.current.deviceOptions[1].label).not.toContain("API");
    });

    it("falls back to a text when the other type cannot send the same", () => {
      const { result } = renderComposer([deviceA, official]);
      act(() => result.current.setField("phone", PHONE));
      act(() => result.current.handleTypeChange("video"));

      act(() => result.current.handleDeviceChange("dev-o"));

      expect(result.current.formData).toMatchObject({
        deviceId: "dev-o",
        deviceType: "WHATSAPP_OFFICIAL",
        messageType: "text",
        phone: PHONE,
        mediaUrl: "",
      });
    });

    it("a file and a template do not follow to another account", () => {
      const other = makeOfficialDevice({ id: "dev-p" });
      const { result } = renderComposer([official, other]);
      act(() => result.current.handleTypeChange("image"));
      act(() =>
        result.current.setField("media", {
          mediaId: "media-1",
          type: "image",
          mimeType: "image/png",
          fileName: "a.png",
          sizeBytes: 1,
        }),
      );
      act(() => result.current.setField("caption", "Foto"));

      act(() => result.current.handleDeviceChange("dev-p"));

      expect(result.current.formData).toMatchObject({
        deviceId: "dev-p",
        messageType: "image",
        media: null,
        caption: "Foto",
      });
      expect(result.current.errors).toEqual({});
    });

    it("sends through Meta, with the country code and a new key each time", async () => {
      sendOfficialMock
        .mockResolvedValueOnce({ messageId: "o-1", status: "PENDING" })
        .mockResolvedValueOnce({ messageId: "o-2", status: "PENDING" });
      const { result } = renderComposer([official]);
      fillTextForm(result, 2);

      await send(result);

      expect(sendMock).not.toHaveBeenCalled();
      const calls = sendOfficialMock.mock.calls.map(([args]) => args);
      expect(calls[0]).toMatchObject({
        deviceId: "dev-o",
        input: {
          to: { phone: `55${PHONE_DIGITS}` },
          message: { type: "text", text: "Olá (1/2)" },
        },
      });
      expect(calls[1].idempotencyKey).not.toBe(calls[0].idempotencyKey);
      expect(result.current.sends).toMatchObject([
        {
          messageId: "o-1",
          status: "PENDING",
          deviceType: "WHATSAPP_OFFICIAL",
        },
        {
          messageId: "o-2",
          status: "PENDING",
          deviceType: "WHATSAPP_OFFICIAL",
        },
      ]);
    });
  });

  describe("an official send with no answer", () => {
    const official = makeOfficialDevice({ id: "dev-o" });
    const noAnswer = () => new AppError("Sem conexão", "NETWORK_ERROR", 0);
    const accepted = (messageId: string) => ({ messageId, status: "PENDING" });
    const requests = () => sendOfficialMock.mock.calls.map(([args]) => args);
    const texts = () => requests().map(({ input }) => input.message.text);
    const row = (messageId: string) => ({
      messageId,
      status: "PENDING",
      deviceType: "WHATSAPP_OFFICIAL",
    });
    const unknown = (request: unknown) => ({ request, phase: "unknown" });

    beforeEach(() => {
      sendOfficialMock.mockReset();
    });

    it("keeps its request, and checks it with the same key and content", async () => {
      sendOfficialMock
        .mockRejectedValueOnce(noAnswer())
        .mockResolvedValueOnce(accepted("o-1"));
      const { result } = renderComposer([official]);
      fillTextForm(result);
      await send(result);

      const [request] = requests();
      const [unconfirmed] = result.current.sends as UnconfirmedSend[];
      expect(unconfirmed).toMatchObject(unknown(request));
      expect(showSuccessMock).not.toHaveBeenCalled();

      // Whatever is in the form by now.
      act(() => result.current.setField("text", "Outra"));
      await act(() => result.current.checkSend(unconfirmed));
      expect(requests()).toEqual([request, request]);
      expect(result.current.sends).toMatchObject([row("o-1")]);
      expect(result.current.isSending).toBe(false);
    });

    it("is what Send repeats while its content does not change", async () => {
      sendOfficialMock
        .mockRejectedValueOnce(noAnswer())
        // This one comes before the API looks for the key: it proves nothing.
        .mockRejectedValueOnce(new AppError("x", ErrorCodes.RATE_LIMIT, 429))
        .mockResolvedValueOnce(accepted("o-1"))
        .mockResolvedValueOnce(accepted("o-2"));
      const { result } = renderComposer([official]);
      fillTextForm(result);
      await send(result);
      const [request] = requests();

      await send(result);
      expect(result.current.sends).toMatchObject([unknown(request)]);

      await send(result);
      expect(requests()).toEqual([request, request, request]);
      expect(result.current.sends).toMatchObject([row("o-1")]);

      // It is known now, so this is another message.
      await send(result);
      expect(requests()[3].input).toEqual(request.input);
      expect(requests()[3].idempotencyKey).not.toBe(request.idempotencyKey);
      expect(result.current.sends).toMatchObject([row("o-2")]);
    });

    it("stays next to a changed message, which is a new send", async () => {
      sendOfficialMock
        .mockRejectedValueOnce(noAnswer())
        .mockResolvedValueOnce(accepted("o-2"))
        .mockResolvedValueOnce(accepted("o-1"));
      const { result } = renderComposer([official]);
      fillTextForm(result);
      await send(result);
      const [request] = requests();

      act(() => result.current.setField("text", "Outra"));
      await send(result);
      expect(requests()[1].input.message.text).toBe("Outra");
      expect(requests()[1].idempotencyKey).not.toBe(request.idempotencyKey);
      expect(result.current.sends).toMatchObject([
        unknown(request),
        row("o-2"),
      ]);

      // Back to the first one, also after both ways to clear.
      act(() => result.current.clearSends());
      act(() => result.current.handleReset());
      fillTextForm(result);
      await send(result);
      expect(requests()[2]).toEqual(request);
      expect(result.current.sends).toMatchObject([row("o-1")]);
    });

    it.each([
      [
        "phone",
        (result: Composer) =>
          result.current.setField("phone", "(11) 97777-6666"),
      ],
      ["device", (result: Composer) => result.current.handleDeviceChange("p")],
    ])("is not the same send for another %s", async (_name, change) => {
      sendOfficialMock
        .mockRejectedValueOnce(noAnswer())
        .mockResolvedValueOnce(accepted("o-2"));
      const { result } = renderComposer([
        official,
        makeOfficialDevice({ id: "p" }),
      ]);
      fillTextForm(result);
      await send(result);
      act(() => change(result));
      await send(result);

      const [first, second] = requests();
      expect(second.idempotencyKey).not.toBe(first.idempotencyKey);
      expect(result.current.sends).toHaveLength(2);
    });

    it("a burst goes on from it, and repeats nothing that was sent", async () => {
      sendOfficialMock
        .mockResolvedValueOnce(accepted("o-1"))
        .mockRejectedValueOnce(noAnswer())
        .mockResolvedValueOnce(accepted("o-2"))
        .mockResolvedValueOnce(accepted("o-3"));
      const { result } = renderComposer([official]);
      fillTextForm(result, 3);
      await send(result);
      expect(sendOfficialMock).toHaveBeenCalledTimes(2);

      await send(result);
      expect(texts()).toEqual([
        "Olá (1/3)",
        "Olá (2/3)",
        "Olá (2/3)",
        "Olá (3/3)",
      ]);
      expect(requests()[2]).toEqual(requests()[1]);
      expect(result.current.sends).toMatchObject(
        ["o-1", "o-2", "o-3"].map(row),
      );
    });

    it("also in a shorter burst, when all of its messages are the same", async () => {
      sendOfficialMock
        .mockResolvedValueOnce(accepted("o-1"))
        .mockRejectedValueOnce(noAnswer())
        .mockResolvedValueOnce(accepted("o-2"));
      const { result } = renderComposer([official]);
      fillTextForm(result, 3);
      act(() => result.current.handleTypeChange("image"));
      act(() =>
        result.current.setField("media", {
          mediaId: "123",
          type: "image",
          mimeType: "image/png",
          fileName: "a.png",
          sizeBytes: 1,
        }),
      );
      await send(result);

      act(() => result.current.setField("count", 1));
      await send(result);
      expect(sendOfficialMock).toHaveBeenCalledTimes(3);
      expect(requests()[2]).toEqual(requests()[1]);
    });

    it("says when a later answer proves that it was not sent", async () => {
      sendOfficialMock
        .mockRejectedValueOnce(noAnswer())
        .mockRejectedValueOnce(
          new AppError("x", ErrorCodes.MEDIA_UNAVAILABLE, 410),
        )
        .mockResolvedValueOnce(accepted("o-1"));
      const { result } = renderComposer([official]);
      fillTextForm(result);
      await send(result);
      await send(result);
      const [request] = requests();
      expect(result.current.sends).toMatchObject([
        { request, phase: "refused" },
      ]);

      await send(result);
      expect(requests()[2].idempotencyKey).not.toBe(request.idempotencyKey);
      expect(result.current.sends).toMatchObject([row("o-1")]);
    });

    describe("a burst that stopped", () => {
      const refused = () =>
        new AppError("x", ErrorCodes.MEDIA_UNAVAILABLE, 410);
      const image = {
        mediaId: "123",
        type: "image" as const,
        mimeType: "image/png",
        fileName: "a.png",
        sizeBytes: 1,
      };
      /** All of its messages are the same. */
      function fillImageForm(result: Composer, count = 3) {
        fillTextForm(result, count);
        act(() => result.current.handleTypeChange("image"));
        act(() => result.current.setField("media", image));
      }
      const keys = () => requests().map((one) => one.idempotencyKey);

      it("goes on from a send that was refused after no answer", async () => {
        sendOfficialMock
          .mockResolvedValueOnce(accepted("o-1"))
          .mockRejectedValueOnce(noAnswer())
          .mockRejectedValueOnce(refused())
          .mockResolvedValueOnce(accepted("o-2"))
          .mockResolvedValueOnce(accepted("o-3"))
          .mockResolvedValue(accepted("again"));
        const { result } = renderComposer([official]);
        fillImageForm(result);
        await send(result);
        await send(result);
        expect(result.current.sends).toMatchObject([
          row("o-1"),
          { phase: "refused" },
        ]);

        await send(result);
        expect(result.current.sends).toMatchObject(
          ["o-1", "o-2", "o-3"].map(row),
        );
        const [first, second, retried, third, fourth] = keys();
        expect(retried).toBe(second);
        expect(new Set([first, second, third, fourth]).size).toBe(4);
        expect(keys()).toHaveLength(5);

        // It is complete, so it starts again.
        await send(result);
        expect(keys()).toHaveLength(8);
      });

      it("goes on from one that was refused at once", async () => {
        sendOfficialMock
          .mockResolvedValueOnce(accepted("o-1"))
          .mockRejectedValueOnce(refused())
          .mockRejectedValueOnce(refused())
          .mockResolvedValueOnce(accepted("o-2"))
          .mockResolvedValueOnce(accepted("o-3"));
        const { result } = renderComposer([official]);
        fillTextForm(result, 3);
        await send(result);
        await send(result);
        // Only one row for the same message.
        expect(result.current.sends).toHaveLength(2);
        await send(result);
        expect(texts()).toEqual([
          "Olá (1/3)",
          "Olá (2/3)",
          "Olá (2/3)",
          "Olá (2/3)",
          "Olá (3/3)",
        ]);
        expect(new Set(keys()).size).toBe(5);
        expect(result.current.sends).toMatchObject(
          ["o-1", "o-2", "o-3"].map(row),
        );
      });

      it("goes on after one that was checked, and was sent", async () => {
        sendOfficialMock
          .mockResolvedValueOnce(accepted("o-1"))
          .mockRejectedValueOnce(noAnswer())
          .mockResolvedValueOnce(accepted("o-2"))
          .mockResolvedValueOnce(accepted("o-3"));
        const { result } = renderComposer([official]);
        fillTextForm(result, 3);
        await send(result);
        await act(() =>
          result.current.checkSend(result.current.sends[1] as UnconfirmedSend),
        );
        await send(result);
        expect(texts().slice(3)).toEqual(["Olá (3/3)"]);
      });

      it("can be dismissed when checking proves nothing, and goes on from there", async () => {
        sendOfficialMock
          .mockResolvedValueOnce(accepted("o-1"))
          .mockRejectedValueOnce(noAnswer())
          .mockRejectedValueOnce(
            new AppError("x", ErrorCodes.DEVICE_NOT_FOUND, 404),
          )
          .mockResolvedValue(accepted("o-2"));
        const { result } = renderComposer([official]);
        fillTextForm(result, 2);
        await send(result);
        const [, unconfirmed] = result.current.sends as UnconfirmedSend[];
        await act(() => result.current.checkSend(unconfirmed));
        expect(result.current.sends[1]).toEqual(unconfirmed);

        act(() =>
          result.current.dismissSend(unconfirmed.request.idempotencyKey),
        );
        expect(result.current.sends).toMatchObject([row("o-1")]);
        await send(result);
        expect(texts().slice(3)).toEqual(["Olá (2/2)"]);
        expect(keys()[3]).not.toBe(keys()[1]);
      });

      it.each<[string, (result: Composer) => void]>([
        ["text", (result) => result.current.setField("text", "Outra")],
        ["count", (result) => result.current.setField("count", 2)],
        [
          "phone",
          (result) => result.current.setField("phone", "(11) 97777-6666"),
        ],
        ["device", (result) => result.current.handleDeviceChange("p")],
      ])("starts again with another %s", async (_name, change) => {
        sendOfficialMock
          .mockResolvedValueOnce(accepted("o-1"))
          .mockRejectedValueOnce(refused())
          .mockResolvedValueOnce(accepted("n-1"))
          .mockRejectedValueOnce(refused());
        const { result } = renderComposer([
          official,
          makeOfficialDevice({ id: "p" }),
        ]);
        fillTextForm(result, 3);
        await send(result);
        act(() => change(result));
        await send(result);
        expect(texts()[2]).toMatch(/ \(1\/\d\)$/);
        expect(result.current.sends).toMatchObject([
          row("n-1"),
          { phase: "refused" },
        ]);
      });

      it("is over when a burst of another size uses its send", async () => {
        sendOfficialMock
          .mockResolvedValueOnce(accepted("o-1"))
          .mockRejectedValueOnce(noAnswer())
          .mockResolvedValueOnce(accepted("o-2"))
          .mockResolvedValue(accepted("new"));
        const { result } = renderComposer([official]);
        fillImageForm(result);
        await send(result);
        act(() => result.current.setField("count", 1));
        await send(result);
        expect(result.current.sends).toMatchObject([row("o-2")]);
        expect(keys()).toHaveLength(3);

        act(() => result.current.setField("count", 3));
        await send(result);
        expect(keys()).toHaveLength(6);
      });

      it("an unofficial one always starts again", async () => {
        sendMock
          .mockResolvedValueOnce(unofficialRow())
          .mockRejectedValueOnce(noAnswer())
          .mockResolvedValueOnce(unofficialRow());
        const { result } = renderComposer([deviceA]);
        fillTextForm(result, 2);
        await send(result);
        sendMock.mockRejectedValueOnce(noAnswer());
        await send(result);
        expect(sendMock.mock.calls[2][0]).toEqual(sendMock.mock.calls[0][0]);
      });
    });

    it("one refused at once says so, and can be cleared", async () => {
      sendOfficialMock.mockRejectedValueOnce(
        new AppError("x", ErrorCodes.WINDOW_CLOSED, 409),
      );
      const { result } = renderComposer([official]);
      fillTextForm(result);
      await send(result);
      expect(result.current.sends).toMatchObject([{ phase: "refused" }]);
      act(() => result.current.clearSends());
      expect(result.current.sends).toEqual([]);
    });

    it("a running send cannot be dismissed", async () => {
      const answer = deferred<ReturnType<typeof accepted>>();
      sendOfficialMock
        .mockRejectedValueOnce(noAnswer())
        .mockReturnValueOnce(answer.promise);
      const { result } = renderComposer([official]);
      fillTextForm(result);
      await send(result);
      const [unconfirmed] = result.current.sends as UnconfirmedSend[];
      let checking!: Promise<void>;
      act(() => {
        checking = result.current.checkSend(unconfirmed);
      });
      act(() => result.current.dismissSend(unconfirmed.request.idempotencyKey));
      expect(result.current.sends).toEqual([unconfirmed]);
      await act(async () => {
        answer.resolve(accepted("o-1"));
        await checking;
      });
      expect(result.current.sends).toMatchObject([row("o-1")]);
    });

    it("changes nothing in an unofficial send", async () => {
      sendMock
        .mockRejectedValueOnce(noAnswer())
        .mockResolvedValueOnce({ ...queued(1), recipient: null } as never);
      const { result } = renderComposer([deviceA]);
      fillTextForm(result);
      await send(result);
      expect(result.current.sends).toEqual([]);
      await send(result);
      expect(result.current.sends).toEqual([queued(1)]);
    });
  });

  describe("where an official message goes", () => {
    const type = (devices: Device[], phone: string) => {
      const { result } = renderComposer(devices);
      act(() =>
        result.current.setField("phone", result.current.maskPhone(phone)),
      );
      return result.current;
    };

    it("is shown before it is sent, also when the code was guessed", () => {
      const official = [makeOfficialDevice()];
      expect(type(official, "2125550123").finalPhone).toBe(
        "+55 (21) 2555-0123",
      );
      expect(type(official, "+1 212 555 0123").finalPhone).toBe(
        "+1 212 555 0123",
      );
      expect(type(official, "+1 2").finalPhone).toBe("");
    });

    it("changes nothing in an unofficial device", () => {
      const composer = type([deviceA], "+5511999998888");
      expect(composer.finalPhone).toBeNull();
      expect(composer.formData.phone).toBe("+55 (11) 99999-8888");
    });
  });
});
