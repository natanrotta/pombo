import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useLocation } from "react-router-dom";
import {
  makeHistorySync,
  makeInstagramDevice,
  makeOfficialDevice,
  makeWhatsAppDevice,
} from "@/test/factories";
import { renderWithProviders } from "@/test/render";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { queryKeys } from "@/core/query/queryKeys";
import type { Device } from "@/modules/devices/domain/entities/Device";

const devices = vi.hoisted(() => ({
  list: vi.fn(),
  getById: vi.fn(),
  rename: vi.fn(),
  connect: vi.fn(),
  getQr: vi.fn(),
  disconnect: vi.fn(),
  unlink: vi.fn(),
  getOfficialSetup: vi.fn(),
  getInstagramSetup: vi.fn(),
  updateOfficialToken: vi.fn(),
  updateInstagramToken: vi.fn(),
  updateWebhooks: vi.fn(),
  testWebhook: vi.fn(),
  delete: vi.fn(),
  listWebhookDeliveries: vi.fn(),
  listConnectionLog: vi.fn(),
  listHistorySyncs: vi.fn(),
  startHistorySync: vi.fn(),
  refreshProfile: vi.fn(),
}));
vi.mock("@/core/di/repositories", () => ({ repositories: { devices } }));
// It needs a data router, which the test one is not.
vi.mock("@/shared/hooks/useUnsavedChangesGuard", () => ({
  useUnsavedChangesGuard: vi.fn(),
}));
const { showSuccess, showError } = vi.hoisted(() => ({
  showSuccess: vi.fn(),
  showError: vi.fn(),
}));
vi.mock("@/shared/hooks/useNotify", () => ({
  useNotify: () => ({
    showSuccess,
    showError,
    showInfo: vi.fn(),
    showWarning: vi.fn(),
  }),
}));

const { DeviceDetailPage } = await import("./DeviceDetailPage");

function Location() {
  const location = useLocation();
  return (
    <output data-testid="location">
      {location.pathname + location.search}
    </output>
  );
}

/** What the router composes in: the messaging module's Sandbox. */
const renderSandbox = (device: Device) => <p>Sandbox de {device.name}</p>;

/** Opens the device's page, with `search` (`?tab=…`) when given. */
const render = (device: Device, search = "") => {
  devices.getById.mockResolvedValue(device);
  return renderWithProviders(
    <>
      <Routes>
        <Route
          path="/devices/:id"
          element={<DeviceDetailPage renderSandbox={renderSandbox} />}
        />
        <Route path="/devices" element={<p>Lista</p>} />
      </Routes>
      <Location />
    </>,
    { initialEntries: [`/devices/${device.id}${search}`] },
  );
};
const location = () => screen.getByTestId("location").textContent;
const panel = async (name: string) => {
  const element = await waitFor(() => {
    const found = document.querySelector<HTMLElement>(`[data-cy="${name}"]`);
    expect(found).not.toBeNull();
    return found!;
  });
  return within(element);
};

/** A promise the test settles by hand, to see the screen while it waits. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.resetAllMocks();
  devices.list.mockResolvedValue([]);
  devices.listWebhookDeliveries.mockResolvedValue([]);
  devices.listConnectionLog.mockResolvedValue([]);
  devices.listHistorySyncs.mockResolvedValue([]);
  devices.getOfficialSetup.mockResolvedValue({
    enabled: true,
    callbackUrl: "https://api.pingo.test/webhook",
    verifyToken: "verify-me",
    fields: ["messages"],
  });
});

describe("a device that cannot be shown", () => {
  it("says it does not exist on a 404", async () => {
    devices.getById.mockRejectedValue(
      new AppError("missing", ErrorCodes.DEVICE_NOT_FOUND, 404),
    );
    renderWithProviders(
      <Routes>
        <Route path="/devices/:id" element={<DeviceDetailPage />} />
      </Routes>,
      { initialEntries: ["/devices/gone"] },
    );
    expect(
      await screen.findByText("Dispositivo não encontrado."),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Erro ao carregar dados. Tente novamente."),
    ).not.toBeInTheDocument();
  });

  it("says it could not be loaded on any other failure", async () => {
    devices.getById.mockRejectedValue(new AppError("down", "INTERNAL", 500));
    renderWithProviders(
      <Routes>
        <Route path="/devices/:id" element={<DeviceDetailPage />} />
      </Routes>,
      { initialEntries: ["/devices/d1"] },
    );
    expect(
      await screen.findByText("Erro ao carregar dados. Tente novamente."),
    ).toBeInTheDocument();
  });
});

describe("the header", () => {
  it("goes back to the devices, and opens the device's conversations", async () => {
    render(makeWhatsAppDevice());
    expect(
      await screen.findByRole("heading", { name: "Vendas" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Dispositivos" })).toHaveAttribute(
      "href",
      "/devices",
    );
    expect(screen.getByRole("link", { name: "Ver conversas" })).toHaveAttribute(
      "href",
      "/inbox?device=d1",
    );
  });
});

describe("the device's own profile", () => {
  it.each([
    ["WhatsApp", makeWhatsAppDevice()],
    ["official", makeOfficialDevice()],
    ["Instagram", makeInstagramDevice()],
  ])(
    "a %s device refreshes its data, with a toast as it starts",
    async (_, device) => {
      devices.refreshProfile.mockResolvedValue({
        ...device,
        profile: { ...device.profile, refreshing: true },
      });
      render(device);
      await userEvent.click(
        await screen.findByRole("button", {
          name: "Atualizar dados do dispositivo",
        }),
      );
      expect(devices.refreshProfile).toHaveBeenCalledWith(device.id);
      expect(showSuccess).toHaveBeenCalledWith(
        "Atualizando os dados do dispositivo. Eles aparecem aqui assim que chegarem.",
      );
      // Busy until the new profile arrives.
      expect(
        await screen.findByRole("button", { name: /Atualizando os dados/ }),
      ).toBeDisabled();
    },
  );

  it("shows the device's photo in the header, and its profile in the data", async () => {
    render(
      makeWhatsAppDevice({
        avatarUrl: "/devices/d1/avatar?v=1",
        profile: {
          name: "Ana Vendas",
          about: "Atendemos das 9h às 18h",
          refreshing: false,
          checkedAt: "2026-12-01T10:00:00.000Z",
        },
      }),
    );
    expect(await screen.findByText("Ana Vendas")).toBeInTheDocument();
    expect(screen.getByText("Atendemos das 9h às 18h")).toBeInTheDocument();
    expect(document.querySelector('[data-cy="device-avatar"]')).not.toBeNull();
  });
});

describe("the tabs", () => {
  it("open on Visão geral and keep the chosen one in the URL", async () => {
    render(makeWhatsAppDevice());
    const tabs = await screen.findByRole("tablist", {
      name: "Seções do dispositivo",
    });
    expect(
      within(tabs)
        .getAllByRole("tab")
        .map((tab) => tab.textContent),
    ).toEqual(["Visão geral", "Webhooks", "Sandbox"]);
    expect(
      within(tabs).getByRole("tab", { name: "Visão geral" }),
    ).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Informações")).toBeInTheDocument();

    await userEvent.click(within(tabs).getByRole("tab", { name: "Webhooks" }));
    expect(location()).toBe("/devices/d1?tab=webhooks");
    expect(await screen.findByLabelText("Ao conectar")).toBeInTheDocument();
    expect(screen.queryByText("Informações")).not.toBeInTheDocument();

    await userEvent.click(within(tabs).getByRole("tab", { name: "Sandbox" }));
    expect(location()).toBe("/devices/d1?tab=sandbox");
    expect(await screen.findByText("Sandbox de Vendas")).toBeInTheDocument();

    await userEvent.click(
      within(tabs).getByRole("tab", { name: "Visão geral" }),
    );
    expect(location()).toBe("/devices/d1");
  });

  it("open on the tab in the URL", async () => {
    render(makeOfficialDevice(), "?tab=webhooks");
    expect(
      await screen.findByLabelText("Status da mensagem"),
    ).toBeInTheDocument();
  });

  it("Webhooks: an official device shows and saves only its own", async () => {
    devices.updateWebhooks.mockResolvedValue(makeOfficialDevice());
    render(makeOfficialDevice(), "?tab=webhooks");
    await screen.findByLabelText("Status da mensagem");
    const section = await panel("device-webhooks");
    expect(section.queryByLabelText("Ao conectar")).not.toBeInTheDocument();
    await userEvent.type(
      section.getByLabelText("Status da mensagem"),
      "https://example.com",
    );
    await userEvent.click(section.getByRole("button", { name: "Salvar" }));
    await waitFor(() =>
      expect(devices.updateWebhooks).toHaveBeenCalledWith("o1", {
        onReceive: null,
        onSend: null,
        onMessageStatus: "https://example.com",
      }),
    );
    expect(screen.getByText("Conversas esperando resposta")).toBeVisible();
  });

  it("Webhooks: a WhatsApp number keeps every webhook of its session", async () => {
    render(
      makeWhatsAppDevice({ identifier: "5511999990000" }),
      "?tab=webhooks",
    );
    await screen.findByLabelText("Ao conectar");
    const section = await panel("device-webhooks");
    for (const label of ["Ao conectar", "Status da mensagem"]) {
      expect(section.getByLabelText(label)).toBeInTheDocument();
    }
  });

  it("put a dot on Webhooks while a webhook was not delivered, from any tab", async () => {
    devices.listWebhookDeliveries.mockResolvedValue([
      {
        id: "w1",
        eventType: "message.received",
        hook: "onReceive",
        attempts: 8,
        lastStatusCode: 503,
        lastError: "http_error",
        createdAt: "2026-12-01T10:00:00.000Z",
      },
    ]);
    render(makeWhatsAppDevice());
    const tab = await screen.findByRole("tab", { name: /Webhooks/ });
    expect(
      await within(tab).findByRole("img", {
        name: "Há webhooks não entregues",
      }),
    ).toBeInTheDocument();

    await userEvent.click(tab);
    expect(
      (await panel("failed-webhooks")).getByText("Ao receber mensagem"),
    ).toBeInTheDocument();
  });

  it("have no dot on Webhooks when every webhook was delivered", async () => {
    render(makeWhatsAppDevice());
    const tab = await screen.findByRole("tab", { name: /Webhooks/ });
    await waitFor(() =>
      expect(devices.listWebhookDeliveries).toHaveBeenCalled(),
    );
    expect(within(tab).queryByRole("img")).not.toBeInTheDocument();
  });

  it("have a Sandbox for an Instagram account too, which sends to its chats", async () => {
    const device = makeInstagramDevice();
    render(device, "?tab=sandbox");
    const tabs = await screen.findByRole("tablist");
    expect(within(tabs).getByRole("tab", { name: "Sandbox" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(
      await screen.findByText(`Sandbox de ${device.name}`),
    ).toBeInTheDocument();
  });

  it("have no Sandbox when the router composes none, even in the URL", async () => {
    devices.getById.mockResolvedValue(makeWhatsAppDevice());
    renderWithProviders(
      <Routes>
        <Route path="/devices/:id" element={<DeviceDetailPage />} />
      </Routes>,
      { initialEntries: ["/devices/d1?tab=sandbox"] },
    );
    const tabs = await screen.findByRole("tablist");
    expect(
      within(tabs).queryByRole("tab", { name: "Sandbox" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Informações")).toBeInTheDocument();
  });
});

describe("the name", () => {
  const save = () => screen.getByRole("button", { name: "Salvar" });

  it("is saved only when it changed, is not empty and fits", async () => {
    render(makeWhatsAppDevice());
    const field = await screen.findByLabelText("Nome do dispositivo");
    expect(field).toHaveValue("Vendas");
    expect(save()).toBeDisabled();

    await userEvent.clear(field);
    expect(save()).toBeDisabled();
    await userEvent.type(field, "   ");
    expect(save()).toBeDisabled();

    await userEvent.clear(field);
    await userEvent.type(field, " Vendas ");
    expect(save()).toBeDisabled();

    await userEvent.clear(field);
    await userEvent.click(field);
    await userEvent.paste("a".repeat(101));
    expect(save()).toBeDisabled();
    expect(screen.getByText("Use até 100 caracteres.")).toBeInTheDocument();

    await userEvent.clear(field);
    await userEvent.type(field, "Suporte");
    expect(save()).toBeEnabled();
    expect(devices.rename).not.toHaveBeenCalled();
  });

  it("saves the trimmed name, which the page then shows", async () => {
    devices.rename.mockImplementation(async (_id: string, name: string) => {
      const renamed = makeWhatsAppDevice({ name });
      devices.getById.mockResolvedValue(renamed);
      return renamed;
    });
    render(makeWhatsAppDevice());
    const field = await screen.findByLabelText("Nome do dispositivo");
    await userEvent.clear(field);
    await userEvent.type(field, "  Suporte  {Enter}");

    await waitFor(() =>
      expect(devices.rename).toHaveBeenCalledWith("d1", "Suporte"),
    );
    expect(
      await screen.findByRole("heading", { name: "Suporte" }),
    ).toBeInTheDocument();
    expect(field).toHaveValue("Suporte");
    expect(save()).toBeDisabled();
    expect(showSuccess).toHaveBeenCalledWith("Nome salvo.");
  });

  it("says next to the field that the name is taken, with no toast", async () => {
    devices.rename.mockRejectedValue(
      new AppError(
        "A device with this name already exists",
        ErrorCodes.DEVICE_NAME_TAKEN,
        409,
      ),
    );
    render(makeWhatsAppDevice());
    const field = await screen.findByLabelText("Nome do dispositivo");
    await userEvent.clear(field);
    await userEvent.type(field, "Suporte{Enter}");

    expect(
      await screen.findByText("Já existe um dispositivo com este nome."),
    ).toBeInTheDocument();
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveValue("Suporte");
    expect(showError).not.toHaveBeenCalled();
    expect(showSuccess).not.toHaveBeenCalled();

    await userEvent.type(field, "s");
    expect(
      screen.queryByText("Já existe um dispositivo com este nome."),
    ).not.toBeInTheDocument();
  });

  it("keeps what was typed when the server refuses it", async () => {
    devices.rename.mockRejectedValue(new Error("offline"));
    render(makeOfficialDevice());
    const field = await screen.findByLabelText("Nome do dispositivo");
    await userEvent.clear(field);
    await userEvent.type(field, "Vendas");
    await userEvent.click(save());

    await waitFor(() => expect(devices.rename).toHaveBeenCalled());
    await waitFor(() => expect(save()).toBeEnabled());
    expect(field).toHaveValue("Vendas");
    expect(screen.getByRole("heading", { name: "Oficial" })).toBeVisible();
    expect(showError).toHaveBeenCalled();
    expect(showSuccess).not.toHaveBeenCalled();
  });
});

describe("the read-only data", () => {
  it("copies the IDs of an official number", async () => {
    const user = userEvent.setup();
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue();
    render(makeOfficialDevice());

    for (const text of ["+55 11 99999-0000", "Loja da Ana", "Alta", "1001"]) {
      expect(await screen.findByText(text)).toBeInTheDocument();
    }
    await user.click(
      screen.getByRole("button", { name: "Copiar o ID da conta" }),
    );
    expect(writeText).toHaveBeenLastCalledWith("1001");
    await user.click(
      screen.getByRole("button", { name: "Copiar o ID do número" }),
    );
    expect(writeText).toHaveBeenLastCalledWith("2002");
    expect(showSuccess).toHaveBeenCalledWith("Copiado!");
  });

  it("copies the ID of an Instagram account", async () => {
    const user = userEvent.setup();
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue();
    render(makeInstagramDevice());

    expect(await screen.findByText("@loja.da.ana")).toBeInTheDocument();
    const copy = screen.getAllByRole("button", { name: /^Copiar/ });
    expect(copy).toHaveLength(1);
    await user.click(copy[0]);
    expect(writeText).toHaveBeenCalledWith("17841400000000001");
  });

  it("has nothing to copy on a WhatsApp number", async () => {
    render(makeWhatsAppDevice({ identifier: null }));
    expect(await screen.findByText("Não pareado")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Copiar/ }),
    ).not.toBeInTheDocument();
  });
});

describe("the connection of a WhatsApp number", () => {
  const connected = makeWhatsAppDevice({ identifier: "5511999990000" });

  it("shows it disconnected only once the server says so", async () => {
    const answer = deferred<{ id: string; status: "DISCONNECTED" }>();
    devices.disconnect.mockReturnValue(answer.promise);
    render(connected);
    const connection = await panel("device-connection");
    await userEvent.click(
      await connection.findByRole("button", { name: "Desconectar" }),
    );

    await waitFor(() => expect(devices.disconnect).toHaveBeenCalledWith("d1"));
    expect(connection.getByText("Sessão ativa no celular")).toBeVisible();
    expect(
      connection.queryByRole("button", { name: "Conectar" }),
    ).not.toBeInTheDocument();

    devices.getById.mockResolvedValue({ ...connected, status: "DISCONNECTED" });
    answer.resolve({ id: "d1", status: "DISCONNECTED" });

    expect(await connection.findByText("Sessão encerrada")).toBeVisible();
    expect(connection.getByRole("button", { name: "Conectar" })).toBeEnabled();
    expect(showSuccess).toHaveBeenCalledWith("Vendas desconectado");
  });

  it("stays connected when the server refuses", async () => {
    devices.disconnect.mockRejectedValue(new Error("offline"));
    render(connected);
    const connection = await panel("device-connection");
    await userEvent.click(
      await connection.findByRole("button", { name: "Desconectar" }),
    );

    await waitFor(() => expect(devices.disconnect).toHaveBeenCalled());
    await waitFor(() =>
      expect(
        connection.getByRole("button", { name: "Desconectar" }),
      ).toBeEnabled(),
    );
    expect(connection.getByText("Sessão ativa no celular")).toBeVisible();
    expect(showSuccess).not.toHaveBeenCalled();
  });

  it("unlinks after a confirmation", async () => {
    devices.unlink.mockResolvedValue({ id: "d1", status: "LOGGED_OUT" });
    render(connected);
    const connection = await panel("device-connection");
    await userEvent.click(
      await connection.findByRole("button", { name: "Desvincular" }),
    );
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(devices.unlink).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole("button", { name: "Desvincular" }));
    await waitFor(() => expect(devices.unlink).toHaveBeenCalledWith("d1"));
  });

  it("syncs the history only after a confirmation", async () => {
    devices.startHistorySync.mockResolvedValue(
      makeHistorySync({ status: "QUEUED", done: 0, total: 0 }),
    );
    render(connected);
    const connection = await panel("device-connection");
    await userEvent.click(
      await connection.findByRole("button", { name: "Sincronizar agora" }),
    );
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(dialog.getByText(/últimos 90 dias de cada conversa/)).toBeVisible();
    expect(devices.startHistorySync).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole("button", { name: "Sincronizar" }));

    await waitFor(() =>
      expect(devices.startHistorySync).toHaveBeenCalledWith("d1"),
    );
    expect(showSuccess).toHaveBeenCalledWith(
      "Sincronização iniciada. Acompanhe no canto da tela.",
    );
    // One import at a time: the button waits for it to end.
    expect(
      await connection.findByText("Uma importação está em andamento."),
    ).toBeVisible();
    expect(
      connection.getByRole("button", { name: "Sincronizar agora" }),
    ).toBeDisabled();
  });

  it("does not sync when the confirmation is dismissed", async () => {
    render(connected);
    const connection = await panel("device-connection");
    await userEvent.click(
      await connection.findByRole("button", { name: "Sincronizar agora" }),
    );
    const dialog = within(await screen.findByRole("alertdialog"));
    await userEvent.click(dialog.getByRole("button", { name: "Cancelar" }));
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(devices.startHistorySync).not.toHaveBeenCalled();
  });

  it("offers the history sync only while connected", async () => {
    render({ ...connected, status: "DISCONNECTED" });
    const connection = await panel("device-connection");
    await connection.findByText("Sessão encerrada");
    expect(
      connection.queryByRole("button", { name: "Sincronizar agora" }),
    ).not.toBeInTheDocument();
  });

  it("connects with the QR Code inline", async () => {
    devices.connect.mockResolvedValue({ id: "d1", status: "CONNECTING" });
    devices.getQr.mockResolvedValue({ status: "QR_PENDING", qr: "2@abc" });
    render(makeWhatsAppDevice({ status: "DISCONNECTED" }));
    const connection = await panel("device-connection");
    expect(devices.connect).not.toHaveBeenCalled();

    await userEvent.click(
      await connection.findByRole("button", { name: "Conectar" }),
    );
    expect(
      await connection.findByRole("img", {
        name: "QR Code para parear o WhatsApp",
      }),
    ).toBeInTheDocument();
    expect(devices.connect).toHaveBeenCalledWith("d1");
    expect(connection.getByText("Renova a cada 20 s")).toBeInTheDocument();

    await userEvent.click(connection.getByRole("button", { name: "Fechar" }));
    expect(
      connection.queryByRole("img", { name: "QR Code para parear o WhatsApp" }),
    ).not.toBeInTheDocument();
  });

  it("does not connect again after a Desconectar once the pairing is done", async () => {
    devices.connect.mockResolvedValue({ id: "d1", status: "CONNECTING" });
    // The pairing block never sees CONNECTED: the page's own poll does.
    devices.getQr.mockResolvedValue({ status: "QR_PENDING", qr: "2@abc" });
    const offline = makeWhatsAppDevice({ status: "DISCONNECTED" });
    const { queryClient } = render(offline);
    const connection = await panel("device-connection");
    await userEvent.click(
      await connection.findByRole("button", { name: "Conectar" }),
    );
    await connection.findByRole("img", {
      name: "QR Code para parear o WhatsApp",
    });

    const online = makeWhatsAppDevice({
      status: "CONNECTED",
      identifier: "5511999990000",
    });
    devices.getById.mockResolvedValue(online);
    await queryClient.invalidateQueries({
      queryKey: queryKeys.devices.detail("d1"),
    });
    expect(
      await connection.findByText("Sessão ativa no celular"),
    ).toBeVisible();
    expect(
      connection.queryByRole("img", { name: "QR Code para parear o WhatsApp" }),
    ).not.toBeInTheDocument();

    devices.getById.mockResolvedValue({ ...online, status: "DISCONNECTED" });
    devices.disconnect.mockResolvedValue({ id: "d1", status: "DISCONNECTED" });
    await userEvent.click(
      connection.getByRole("button", { name: "Desconectar" }),
    );
    expect(await connection.findByText("Sessão encerrada")).toBeVisible();
    expect(connection.getByRole("button", { name: "Conectar" })).toBeEnabled();
    expect(
      connection.queryByRole("img", { name: "QR Code para parear o WhatsApp" }),
    ).not.toBeInTheDocument();
    expect(devices.connect).toHaveBeenCalledTimes(1);
  });

  it("stops renewing the QR Code once another tab is open", async () => {
    devices.connect.mockResolvedValue({ id: "d1", status: "CONNECTING" });
    devices.getQr.mockResolvedValue({ status: "QR_PENDING", qr: "2@abc" });
    const { queryClient } = render(
      makeWhatsAppDevice({ status: "DISCONNECTED" }),
    );
    // The QR poll runs only while a screen watches it (the timing itself is
    // in WhatsAppPairingPanel.spec).
    const watchedQr = () =>
      queryClient
        .getQueryCache()
        .getAll()
        .filter(
          (query) =>
            query.queryKey.includes("qr") && query.getObserversCount() > 0,
        );
    const connection = await panel("device-connection");
    await userEvent.click(
      await connection.findByRole("button", { name: "Conectar" }),
    );
    await connection.findByRole("img", {
      name: "QR Code para parear o WhatsApp",
    });
    expect(watchedQr()).toHaveLength(1);

    await userEvent.click(screen.getByRole("tab", { name: "Webhooks" }));
    await screen.findByLabelText("Ao conectar");
    expect(watchedQr()).toHaveLength(0);
  });
});

describe("a device of Meta's APIs", () => {
  it("shows its state, with no session to drive", async () => {
    render(makeOfficialDevice());
    const connection = await panel("device-connection");
    expect(await connection.findByText("Conta conectada")).toBeVisible();
    for (const name of ["Conectar", "Desconectar", "Desvincular"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
    expect(devices.listConnectionLog).not.toHaveBeenCalled();
  });

  it("has the checklist until the first webhook", async () => {
    render(makeOfficialDevice({ status: "PENDING_WEBHOOK" }));
    expect(await screen.findByText("verify-me")).toBeInTheDocument();
  });

  it("an Instagram account has no session either", async () => {
    render(makeInstagramDevice());
    expect(await screen.findByText("Conta conectada")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Desconectar" }),
    ).not.toBeInTheDocument();
  });
});

describe("the credentials", () => {
  it("a WhatsApp number has none", async () => {
    render(makeWhatsAppDevice());
    await screen.findByText("Informações");
    expect(screen.queryByText("Credenciais")).not.toBeInTheDocument();
  });

  it("say how the token is and replace it, masked and not kept", async () => {
    devices.updateOfficialToken.mockResolvedValue(makeOfficialDevice());
    const { queryClient } = render(
      makeOfficialDevice({
        status: "CREDENTIALS_INVALID",
        statusReason: "auth_invalid",
      }),
    );
    const credentials = await panel("device-credentials");
    expect(credentials.getByText("Token inválido")).toBeVisible();
    expect(
      credentials.getByText(/todos os números da mesma conta/),
    ).toBeVisible();

    const field = credentials.getByLabelText("Novo token de acesso");
    expect(field).toHaveAttribute("type", "password");
    const replace = credentials.getByRole("button", { name: "Trocar token" });
    expect(replace).toBeDisabled();

    await userEvent.type(field, " too-short ");
    await userEvent.click(replace);
    expect(
      credentials.getByText(/de 20 a 1000 caracteres/),
    ).toBeInTheDocument();
    expect(devices.updateOfficialToken).not.toHaveBeenCalled();

    const token = "fake-new-meta-token-for-the-specs";
    await userEvent.clear(field);
    await userEvent.type(field, ` ${token} `);
    await userEvent.click(replace);
    await waitFor(() => expect(field).toHaveValue(""));
    expect(devices.updateOfficialToken).toHaveBeenCalledWith("o1", token);
    expect(devices.updateInstagramToken).not.toHaveBeenCalled();
    expect(showSuccess).toHaveBeenCalledWith("Token trocado.");
    await waitFor(() =>
      expect(queryClient.getMutationCache().getAll()).toHaveLength(0),
    );
  });

  it("an Instagram account replaces its own token", async () => {
    devices.updateInstagramToken.mockResolvedValue(makeInstagramDevice());
    render(makeInstagramDevice({ tokenExpiresAt: "2020-01-01T00:00:00.000Z" }));
    const credentials = await panel("device-credentials");
    expect(credentials.getByText("Token vencido")).toBeVisible();
    expect(credentials.getByText(/só para esta conta/)).toBeVisible();

    const token = "fake-new-instagram-token-for-specs";
    await userEvent.type(
      credentials.getByLabelText("Novo token de acesso"),
      token,
    );
    await userEvent.click(
      credentials.getByRole("button", { name: "Trocar token" }),
    );
    await waitFor(() =>
      expect(devices.updateInstagramToken).toHaveBeenCalledWith("i1", token),
    );
    expect(devices.updateOfficialToken).not.toHaveBeenCalled();
  });

  it("say when a token never expires", async () => {
    render(makeOfficialDevice());
    const credentials = await panel("device-credentials");
    expect(credentials.getByText("Token válido · não expira")).toBeVisible();
  });
});

describe("deleting", () => {
  it("asks first, then deletes through the device's route and goes back", async () => {
    devices.delete.mockResolvedValue(undefined);
    render(makeOfficialDevice());
    await userEvent.click(
      await screen.findByRole("button", { name: "Excluir" }),
    );
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(dialog.getByText("Excluir Oficial?")).toBeVisible();
    expect(dialog.getByText(/continua na sua conta da Meta/)).toBeVisible();
    expect(devices.delete).not.toHaveBeenCalled();

    await userEvent.click(dialog.getByRole("button", { name: "Excluir" }));
    await waitFor(() =>
      expect(devices.delete).toHaveBeenCalledWith(
        expect.objectContaining({ id: "o1", type: "WHATSAPP_OFFICIAL" }),
      ),
    );
    expect(await screen.findByText("Lista")).toBeInTheDocument();
    expect(location()).toBe("/devices");
    expect(showSuccess).toHaveBeenCalledWith("Oficial excluído");
  });

  it("keeps the device when the dialog is cancelled", async () => {
    render(makeWhatsAppDevice());
    await userEvent.click(
      await screen.findByRole("button", { name: "Excluir" }),
    );
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(dialog.queryByText(/continua/)).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Cancelar" }));
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    expect(devices.delete).not.toHaveBeenCalled();
    expect(location()).toBe("/devices/d1");
  });
});
