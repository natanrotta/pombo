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
      expect(result.current.sends).toEqual([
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
