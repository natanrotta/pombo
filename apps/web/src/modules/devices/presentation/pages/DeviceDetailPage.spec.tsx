import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { makeOfficialDevice, makeWhatsAppDevice } from "@/test/factories";
import { renderWithProviders } from "@/test/render";
import type { Device } from "@/modules/devices/domain/entities/Device";

const devices = vi.hoisted(() => ({
  getById: vi.fn(),
  getOfficialSetup: vi.fn(),
  updateOfficialToken: vi.fn(),
  updateWebhooks: vi.fn(),
  delete: vi.fn(),
  listWebhookDeliveries: vi.fn(),
  listConnectionLog: vi.fn(),
}));
vi.mock("@/core/di/repositories", () => ({ repositories: { devices } }));
// It needs a data router, which the test one is not.
vi.mock("@/shared/hooks/useUnsavedChangesGuard", () => ({
  useUnsavedChangesGuard: vi.fn(),
}));
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useParams: () => ({ id: "x" }),
}));

const { DeviceDetailPage } = await import("./DeviceDetailPage");

const render = (device: Device) => {
  devices.getById.mockResolvedValue(device);
  return renderWithProviders(<DeviceDetailPage />);
};
const webhooks = async () => {
  await screen.findByText("Webhooks");
  return within(
    document.querySelector<HTMLElement>('[data-cy="device-webhooks"]')!,
  );
};

beforeEach(() => {
  vi.resetAllMocks();
  devices.listWebhookDeliveries.mockResolvedValue([]);
  devices.listConnectionLog.mockResolvedValue([]);
  devices.getOfficialSetup.mockResolvedValue({
    enabled: true,
    callbackUrl: "https://api.pingo.test/webhook",
    verifyToken: "verify-me",
    fields: ["messages"],
  });
});

describe("an official device", () => {
  it("has its data, and nothing about a session", async () => {
    render(makeOfficialDevice());
    for (const text of [
      "Ativo",
      "+55 11 99999-0000",
      "Loja da Ana",
      "Alta",
      "Não expira",
      "1001",
      "2002",
    ]) {
      expect(await screen.findByText(text)).toBeInTheDocument();
    }
    for (const name of ["Conectar", "Desconectar", "Desvincular"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
    expect(screen.getByText("Conversas esperando resposta")).toBeVisible();
    for (const text of ["Histórico de conexão", "Aprovar antes de enviar"]) {
      expect(screen.queryByText(text)).not.toBeInTheDocument();
    }
    expect(devices.listConnectionLog).not.toHaveBeenCalled();
    expect(devices.getOfficialSetup).not.toHaveBeenCalled();
  });

  it("shows and saves only its own webhooks", async () => {
    devices.updateWebhooks.mockResolvedValue(makeOfficialDevice());
    render(makeOfficialDevice());
    const section = await webhooks();
    expect(section.queryByLabelText("Ao conectar")).not.toBeInTheDocument();
    await userEvent.type(
      section.getByLabelText("Alertas"),
      "https://example.com",
    );
    await userEvent.click(section.getByRole("button", { name: "Salvar" }));
    await waitFor(() =>
      expect(devices.updateWebhooks).toHaveBeenCalledWith("o1", {
        onReceive: null,
        onSend: null,
        onMessageStatus: null,
        onAlert: "https://example.com",
      }),
    );
  });

  it("has the checklist until the first webhook", async () => {
    render(makeOfficialDevice({ status: "PENDING_WEBHOOK" }));
    expect(await screen.findByText("verify-me")).toBeInTheDocument();
    expect(
      screen.getByText("Aguardando o primeiro webhook"),
    ).toBeInTheDocument();
  });

  it("says why it stopped, and takes a new token that is not kept", async () => {
    devices.updateOfficialToken.mockResolvedValue(makeOfficialDevice());
    const { queryClient } = render(
      makeOfficialDevice({
        status: "CREDENTIALS_INVALID",
        statusReason: "auth_invalid",
      }),
    );
    await screen.findByText("O Pingo perdeu o acesso à Meta");
    expect(screen.getAllByText(/O acesso à Meta expirou/)).not.toHaveLength(0);

    const field = screen.getByLabelText("Novo token de acesso");
    const save = screen.getByRole("button", { name: "Trocar token" });
    await userEvent.type(field, " too-short ");
    await userEvent.click(save);
    expect(screen.getByText(/de 20 a 1000 caracteres/)).toBeInTheDocument();
    expect(devices.updateOfficialToken).not.toHaveBeenCalled();

    const token = "fake-new-meta-token-for-the-specs";
    await userEvent.clear(field);
    await userEvent.type(field, ` ${token} `);
    await userEvent.click(save);
    await waitFor(() => expect(field).toHaveValue(""));
    expect(devices.updateOfficialToken).toHaveBeenCalledWith("o1", token);
    await waitFor(() =>
      expect(queryClient.getMutationCache().getAll()).toHaveLength(0),
    );
  });

  it("is deleted through its own route", async () => {
    devices.delete.mockResolvedValue(undefined);
    render(makeOfficialDevice());
    await userEvent.click(
      await screen.findByRole("button", { name: "Excluir" }),
    );
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(dialog.getByText(/continua na sua conta da Meta/)).toBeVisible();
    await userEvent.click(dialog.getByRole("button", { name: "Excluir" }));
    await waitFor(() =>
      expect(devices.delete).toHaveBeenCalledWith(
        expect.objectContaining({ id: "o1", type: "WHATSAPP_OFFICIAL" }),
      ),
    );
  });
});

it("an unofficial device keeps its session, its settings and every webhook", async () => {
  render(makeWhatsAppDevice({ identifier: "5511999990000" }));
  const section = await webhooks();
  expect(section.getByLabelText("Ao conectar")).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Desconectar" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Aprovar antes de enviar")).toBeInTheDocument();
  expect(screen.queryByText("Credenciais")).not.toBeInTheDocument();
});
