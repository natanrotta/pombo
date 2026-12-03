import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import {
  makeChat,
  makeInstagramDevice,
  makeOfficialDevice,
  makeWhatsAppDevice,
} from "@/test/factories";
import { renderWithProviders } from "@/test/render";

const repositories = vi.hoisted(() => ({
  conversations: { startChat: vi.fn(), findInboxChats: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({ repositories }));
const toaster = vi.hoisted(() => ({ create: vi.fn(), isVisible: vi.fn() }));
vi.mock("@/components/ui/toaster", () => ({ toaster }));

const { NewChatModal } = await import("./NewChatModal");
const { startsChats } =
  await import("@/modules/conversations/presentation/utils/startsChats");
const { conversations } = repositories;

const DEVICES = [
  makeWhatsAppDevice({ id: "qr", name: "Vendas" }),
  makeWhatsAppDevice({ id: "off", name: "Desligado", status: "DISCONNECTED" }),
  makeOfficialDevice({ id: "official", name: "Oficial" }),
  makeInstagramDevice({ id: "insta", name: "Loja" }),
];

const renderModal = (devices = DEVICES) => {
  const onStarted = vi.fn();
  const onClose = vi.fn();
  renderWithProviders(
    <NewChatModal
      isOpen
      onClose={onClose}
      devices={devices}
      onStarted={onStarted}
    />,
  );
  return { onStarted, onClose };
};

const deviceSelect = () =>
  screen.getByRole("combobox", { name: "Dispositivo" });
const phoneField = () => screen.getByRole("textbox", { name: "Número" });
const submit = () =>
  userEvent.click(screen.getByRole("button", { name: "Abrir conversa" }));

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  conversations.findInboxChats.mockResolvedValue([]);
});

describe("startsChats", () => {
  it("is WhatsApp, by QR code or official, that can send now", () => {
    expect(DEVICES.filter(startsChats).map(({ id }) => id)).toEqual([
      "qr",
      "official",
    ]);
  });
});

describe("NewChatModal", () => {
  it("offers only the WhatsApp devices that are connected", () => {
    renderModal();
    const options = within(deviceSelect())
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(options).toEqual(["Vendas", "Oficial"]);
  });

  it("opens the chat of the number, with its country code", async () => {
    const chat = makeChat({ id: "c1", deviceId: "qr" });
    conversations.startChat.mockResolvedValue(chat);
    const { onStarted, onClose } = renderModal();

    await userEvent.type(phoneField(), "48999999999");
    expect(screen.getByRole("status")).toHaveTextContent("A conversa será com +55 (48) 99999-9999.");
    await submit();

    await waitFor(() =>
      expect(conversations.startChat).toHaveBeenCalledWith(
        "qr",
        "5548999999999",
      ),
    );
    await waitFor(() => expect(onStarted).toHaveBeenCalledWith(chat));
    expect(onClose).toHaveBeenCalled();
  });

  it("refuses a number that is too short, before asking the API", async () => {
    renderModal();
    await userEvent.type(phoneField(), "123");
    await submit();

    expect(
      await screen.findByText(/Digite o número com DDD/),
    ).toBeInTheDocument();
    expect(conversations.startChat).not.toHaveBeenCalled();
  });

  it("says under the field why the API refused the number", async () => {
    conversations.startChat.mockRejectedValue(
      new AppError("Número sem WhatsApp", ErrorCodes.NUMBER_NOT_ON_WHATSAPP, 422),
    );
    const { onStarted } = renderModal();
    await userEvent.type(phoneField(), "48999999999");
    await submit();

    expect(await screen.findByText("Número sem WhatsApp")).toBeInTheDocument();
    expect(onStarted).not.toHaveBeenCalled();
  });

  it("warns about templates on an official number", async () => {
    renderModal();
    expect(screen.queryByText(/precisa ser um modelo/)).not.toBeInTheDocument();

    await userEvent.selectOptions(deviceSelect(), "official");

    expect(screen.getByText(/precisa ser um modelo/)).toBeInTheDocument();
  });

  it("says what to connect when no device can start one", () => {
    renderModal([makeInstagramDevice()]);
    expect(
      screen.getByText(/Conecte um dispositivo do WhatsApp/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Abrir conversa" }),
    ).toBeDisabled();
  });
});
