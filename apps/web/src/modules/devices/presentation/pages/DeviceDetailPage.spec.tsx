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
import { formatDateTime } from "@/shared/utils/date";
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
  checkOfficialHealth: vi.fn(),
  checkInstagramHealth: vi.fn(),
  updateWebhooks: vi.fn(),
  testWebhook: vi.fn(),
  delete: vi.fn(),
  listWebhookDeliveries: vi.fn(),
  listHistorySyncs: vi.fn(),
  startHistorySync: vi.fn(),
  refreshProfile: vi.fn(),
  uploadAvatar: vi.fn(),
}));
vi.mock("@/core/di/repositories", () => ({ repositories: { devices } }));
const facebook = vi.hoisted(() => ({
  loadFacebookSdk: vi.fn(),
  loadedFacebookSdk: vi.fn(),
  loginWithFacebook: vi.fn(),
}));
vi.mock("@/shared/lib/facebook-sdk", () => facebook);
// It needs a data router, which the test one is not.
vi.mock("@/shared/hooks/useUnsavedChangesGuard", () => ({
  useUnsavedChangesGuard: vi.fn(),
}));
const { showSuccess, showError, showWarning } = vi.hoisted(() => ({
  showSuccess: vi.fn(),
  showError: vi.fn(),
  showWarning: vi.fn(),
}));
vi.mock("@/shared/hooks/useNotify", () => ({
  useNotify: () => ({
    showSuccess,
    showError,
    showInfo: vi.fn(),
    showWarning,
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
  const header = () =>
    within(document.querySelector<HTMLElement>('[data-cy="page-header"]')!);

  it("goes back to the devices, and opens the device's conversations", async () => {
    render(makeWhatsAppDevice());
    expect(
      await screen.findByRole("heading", { name: "Vendas" }),
    ).toBeInTheDocument();
    expect(header().getByRole("link", { name: "Voltar" })).toHaveAttribute(
      "href",
      "/devices",
    );
    expect(
      header().getByRole("link", { name: "Dispositivos" }),
    ).toHaveAttribute("href", "/devices");
    expect(
      header().getByRole("link", { name: "Ver conversas" }),
    ).toHaveAttribute("href", "/inbox?device=d1");
  });

  it("goes back to the list from the back button", async () => {
    render(makeWhatsAppDevice());
    await screen.findByRole("heading", { name: "Vendas" });
    await userEvent.click(header().getByRole("link", { name: "Voltar" }));
    expect(await screen.findByText("Lista")).toBeInTheDocument();
    expect(location()).toBe("/devices");
  });

  it.each([
    [makeWhatsAppDevice(), "Conectado"],
    [makeWhatsAppDevice({ status: "DISCONNECTED" }), "Desconectado"],
    [
      makeOfficialDevice({ status: "PENDING_WEBHOOK" }),
      "Aguardando o primeiro webhook",
    ],
    [makeInstagramDevice({ status: "CREDENTIALS_INVALID" }), "Token inválido"],
  ])(
    "says the state of a $type as a plain label ($status)",
    async (device, label) => {
      render(device);
      await screen.findByRole("heading", { name: device.name });
      const status = document.querySelector('[data-cy="device-status-label"]');
      expect(status).toHaveTextContent(label);
      expect(header().getByText(label)).toBeInTheDocument();
    },
  );

  it("has only Ver conversas on the right: no refresh in the header", async () => {
    render(makeWhatsAppDevice());
    await screen.findByRole("heading", { name: "Vendas" });
    // The back button and the breadcrumb are links; no button at all.
    expect(header().queryAllByRole("button")).toHaveLength(0);
    expect(
      header()
        .getAllByRole("link")
        .map((item) => item.getAttribute("aria-label") ?? item.textContent),
    ).toEqual(["Voltar", "Dispositivos", "Ver conversas"]);
    expect(header().queryByText("Atualizar dados do dispositivo")).toBeNull();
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
      const connection = await panel("device-connection");
      await userEvent.click(
        await connection.findByRole("button", {
          name: "Atualizar dados do dispositivo",
        }),
      );
      expect(devices.refreshProfile).toHaveBeenCalledWith(device.id);
      expect(showSuccess).toHaveBeenCalledWith(
        "Atualizando os dados do dispositivo. Eles aparecem aqui assim que chegarem.",
      );
      // Busy until the new profile arrives.
      expect(
        await connection.findByRole("button", { name: /Atualizando os dados/ }),
      ).toBeDisabled();
    },
  );

  it("shows the device's photo in Identificação, and its profile in the account", async () => {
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
    const account = await panel("device-account");
    expect(account.getByText("Ana Vendas")).toBeInTheDocument();
    expect(account.getByText("Atendemos das 9h às 18h")).toBeInTheDocument();
    const identity = await panel("device-identity");
    expect(identity.getByText("Imagem do dispositivo")).toBeInTheDocument();
    expect(
      document.querySelector(
        '[data-cy="device-identity"] [data-cy="device-avatar"]',
      ),
    ).not.toBeNull();
  });
});

describe("the device's image", () => {
  const input = () =>
    document.querySelector<HTMLInputElement>('[data-cy="device-image-input"]')!;
  const file = (name: string, type: string, size = 1024) => {
    const picked = new File(["x"], name, { type });
    Object.defineProperty(picked, "size", { value: size });
    return picked;
  };
  // `upload` honors `accept`; these specs check the component's own guard.
  const user = () => userEvent.setup({ applyAccept: false });

  it("Enviar imagem opens the file picker, for PNG, JPG or WEBP", async () => {
    render(makeWhatsAppDevice());
    const identity = await panel("device-identity");
    expect(input()).toHaveAttribute(
      "accept",
      "image/png,image/jpeg,image/webp",
    );
    const click = vi.spyOn(input(), "click");
    await userEvent.click(
      identity.getByRole("button", { name: "Enviar imagem" }),
    );
    expect(click).toHaveBeenCalled();
  });

  it.each([
    ["image/png", "foto.png"],
    ["image/jpeg", "foto.jpg"],
    ["image/webp", "foto.webp"],
  ])("uploads a valid %s and says it was saved", async (type, name) => {
    devices.uploadAvatar.mockResolvedValue(
      makeWhatsAppDevice({ avatarUrl: "/devices/d1/avatar?v=2" }),
    );
    render(makeWhatsAppDevice());
    await panel("device-identity");
    const picked = file(name, type, 2 * 1024 * 1024);
    await user().upload(input(), picked);

    await waitFor(() =>
      expect(devices.uploadAvatar).toHaveBeenCalledWith("d1", picked),
    );
    await waitFor(() =>
      expect(showSuccess).toHaveBeenCalledWith("Imagem salva."),
    );
    expect(showError).not.toHaveBeenCalled();
  });

  it.each([
    ["a GIF", file("foto.gif", "image/gif")],
    ["an image over 2 MB", file("foto.png", "image/png", 2 * 1024 * 1024 + 1)],
  ])("refuses %s without calling the API", async (_, picked) => {
    render(makeWhatsAppDevice());
    await panel("device-identity");
    await user().upload(input(), picked);

    expect(showError).toHaveBeenCalledWith(
      null,
      "Envie uma imagem PNG, JPG ou WEBP de até 2 MB.",
    );
    expect(devices.uploadAvatar).not.toHaveBeenCalled();
    expect(showSuccess).not.toHaveBeenCalled();
  });

  it("says nothing was saved when the API refuses it", async () => {
    devices.uploadAvatar.mockRejectedValue(new Error("offline"));
    render(makeWhatsAppDevice());
    await panel("device-identity");
    await user().upload(input(), file("foto.png", "image/png"));

    await waitFor(() => expect(devices.uploadAvatar).toHaveBeenCalled());
    await waitFor(() => expect(showError).toHaveBeenCalled());
    expect(showSuccess).not.toHaveBeenCalled();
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
    expect(screen.getByText("Identificação")).toBeInTheDocument();

    await userEvent.click(within(tabs).getByRole("tab", { name: "Webhooks" }));
    expect(location()).toBe("/devices/d1?tab=webhooks");
    expect(
      await screen.findByRole("button", {
        name: "Adicionar URL · Ao conectar",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Identificação")).not.toBeInTheDocument();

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
      await screen.findByRole("button", {
        name: "Adicionar URL · Status da mensagem",
      }),
    ).toBeInTheDocument();
  });

  it("Webhooks: an official device shows and saves only its own", async () => {
    devices.updateWebhooks.mockResolvedValue(makeOfficialDevice());
    render(makeOfficialDevice(), "?tab=webhooks");
    const section = await panel("device-webhooks");
    expect(section.getByText("Eventos")).toBeInTheDocument();
    expect(
      section.queryByRole("button", { name: "Adicionar URL · Ao conectar" }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      await section.findByRole("button", {
        name: "Adicionar URL · Status da mensagem",
      }),
    );
    await userEvent.type(
      section.getByLabelText("Status da mensagem"),
      "https://example.com",
    );
    await userEvent.click(section.getByRole("button", { name: "Salvar" }));
    await waitFor(() =>
      expect(devices.updateWebhooks).toHaveBeenCalledWith("o1", {
        onMessageStatus: "https://example.com",
      }),
    );
    expect(
      (await panel("waiting-chats")).getByText("Webhook programável"),
    ).toBeVisible();
  });

  it("Webhooks: a WhatsApp number keeps every webhook of its session", async () => {
    render(
      makeWhatsAppDevice({ identifier: "5511999990000" }),
      "?tab=webhooks",
    );
    const section = await panel("device-webhooks");
    for (const label of [
      "Ao conectar",
      "Ao desconectar",
      "Ao receber mensagem",
      "Ao enviar mensagem",
      "Status da mensagem",
    ]) {
      expect(
        await section.findByRole("button", {
          name: `Adicionar URL · ${label}`,
        }),
      ).toBeInTheDocument();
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
    expect(screen.queryByText("Identificação")).not.toBeInTheDocument();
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
    expect(screen.getByText("Identificação")).toBeInTheDocument();
  });
});

describe("the name", () => {
  const save = () =>
    within(
      document.querySelector<HTMLElement>('[data-cy="device-identity"]')!,
    ).getByRole("button", { name: "Salvar" });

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
  it.each([
    [makeWhatsAppDevice(), "Sessão do WhatsApp"],
    [makeOfficialDevice(), "Conta do WhatsApp Business"],
    [makeInstagramDevice(), "Conta do Instagram"],
  ])(
    "splits who a $type is from the account behind it",
    async (device, title) => {
      render(device);
      const identity = await panel("device-identity");
      expect(identity.getByText("Identificação")).toBeInTheDocument();
      expect(identity.getByLabelText("Nome do dispositivo")).toHaveValue(
        device.name,
      );
      const account = await panel("device-account");
      expect(account.getByText(title)).toBeInTheDocument();
    },
  );

  it("copies the IDs of an official number", async () => {
    const user = userEvent.setup();
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue();
    render(makeOfficialDevice());

    const identity = await panel("device-identity");
    expect(identity.getByText("+55 11 99999-0000")).toBeInTheDocument();
    const account = await panel("device-account");
    for (const text of ["Loja da Ana", "Alta", "1001", "2002"]) {
      expect(account.getByText(text)).toBeInTheDocument();
    }
    // Told by the credentials badge and the session card instead.
    expect(account.queryByText("Validade do token")).toBeNull();
    expect(account.queryByText("Primeiro webhook")).toBeNull();
    await user.click(
      account.getByRole("button", { name: "Copiar o ID da conta" }),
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

    expect(
      (await panel("device-identity")).getByText("@loja.da.ana"),
    ).toBeInTheDocument();
    const account = await panel("device-account");
    expect(account.getByText("17841400000000001")).toBeInTheDocument();
    const copy = screen.getAllByRole("button", { name: /^Copiar/ });
    expect(copy).toHaveLength(1);
    await user.click(copy[0]);
    expect(writeText).toHaveBeenCalledWith("17841400000000001");
  });

  it("has nothing to copy on a WhatsApp number", async () => {
    render(makeWhatsAppDevice({ identifier: null }));
    expect(
      (await panel("device-identity")).getByText("Não pareado"),
    ).toBeInTheDocument();
    const account = await panel("device-account");
    expect(account.getByText("QR Code")).toBeInTheDocument();
    expect(account.getByText("Nunca conectado")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Copiar/ }),
    ).not.toBeInTheDocument();
  });
});

describe("the connection of a WhatsApp number", () => {
  const connected = makeWhatsAppDevice({ identifier: "5511999990000" });

  it("says since when it is connected, with a full-width Desconectar", async () => {
    const since = "2026-11-30T12:00:00.000Z";
    render({ ...connected, lastConnectedAt: since });
    const connection = await panel("device-connection");
    expect(
      await connection.findByText("Sessão ativa no celular"),
    ).toBeVisible();
    expect(connection.getByText("Conectado desde")).toBeInTheDocument();
    expect(connection.getByText(formatDateTime(since))).toBeInTheDocument();
    expect(
      connection.getByText(/Desconectar pausa a sessão e mantém o pareamento/),
    ).toBeInTheDocument();
    expect(
      connection.queryByRole("button", { name: "Conectar" }),
    ).not.toBeInTheDocument();
  });

  it("has no since row while offline", async () => {
    render({ ...connected, status: "DISCONNECTED" });
    const connection = await panel("device-connection");
    await connection.findByText("Sessão encerrada");
    expect(connection.queryByText("Conectado desde")).toBeNull();
    expect(connection.getByText(/O pareamento está salvo/)).toBeInTheDocument();
  });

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

  it("unlinks from the danger zone, after a confirmation", async () => {
    devices.unlink.mockResolvedValue({ id: "d1", status: "LOGGED_OUT" });
    render(connected);
    const connection = await panel("device-connection");
    expect(
      connection.queryByRole("button", { name: "Desvincular" }),
    ).not.toBeInTheDocument();
    const danger = await panel("device-danger");
    expect(danger.getByText("Zona de perigo")).toBeInTheDocument();
    await userEvent.click(
      await danger.findByRole("button", { name: "Desvincular" }),
    );
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(dialog.getByText("Desvincular o número")).toBeVisible();
    expect(devices.unlink).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole("button", { name: "Desvincular" }));
    await waitFor(() => expect(devices.unlink).toHaveBeenCalledWith("d1"));
    expect(showSuccess).toHaveBeenCalledWith("Dispositivo desvinculado.");
  });

  it("has nothing to unlink before it is paired", async () => {
    render(makeWhatsAppDevice({ identifier: null, status: "DISCONNECTED" }));
    const danger = await panel("device-danger");
    expect(danger.getByRole("button", { name: "Excluir" })).toBeInTheDocument();
    expect(
      danger.queryByRole("button", { name: "Desvincular" }),
    ).not.toBeInTheDocument();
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
    await screen.findByRole("button", { name: "Adicionar URL · Ao conectar" });
    expect(watchedQr()).toHaveLength(0);
  });
});

describe("a device of Meta's APIs", () => {
  it("shows its state, with no session to drive", async () => {
    render(makeOfficialDevice());
    const connection = await panel("device-connection");
    expect(await connection.findByText("Conta conectada")).toBeVisible();
    expect(connection.getByText("Ativo desde")).toBeInTheDocument();
    expect(connection.getByText("Primeiro webhook")).toBeInTheDocument();
    expect(
      connection.getAllByText(formatDateTime("2026-01-01T00:00:00.000Z")),
    ).toHaveLength(2);
    for (const name of ["Conectar", "Desconectar", "Desvincular"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
  });

  it("has the checklist until the first webhook", async () => {
    render(
      makeOfficialDevice({ status: "PENDING_WEBHOOK", firstWebhookAt: null }),
    );
    expect(await screen.findByText("verify-me")).toBeInTheDocument();
    const connection = await panel("device-connection");
    expect(
      connection.getByText("Aguardando o primeiro webhook"),
    ).toBeInTheDocument();
    expect(connection.getByText("Ainda não chegou")).toBeInTheDocument();
    expect(connection.queryByText("Ativo desde")).toBeNull();
  });

  it("has no checklist once active", async () => {
    render(makeOfficialDevice());
    await panel("device-credentials");
    expect(screen.queryByText("verify-me")).not.toBeInTheDocument();
  });

  it("says what to do when the token was refused", async () => {
    render(makeOfficialDevice({ status: "CREDENTIALS_INVALID" }));
    const connection = await panel("device-connection");
    expect(await connection.findByText("Conta desconectada")).toBeVisible();
    expect(
      connection.getByText(
        "Entre de novo com Facebook em Credenciais para voltar a enviar.",
      ),
    ).toBeInTheDocument();
  });

  it("can only be deleted: nothing to unlink", async () => {
    render(makeOfficialDevice());
    const danger = await panel("device-danger");
    expect(danger.getByRole("button", { name: "Excluir" })).toBeInTheDocument();
    expect(
      danger.queryByRole("button", { name: "Desvincular" }),
    ).not.toBeInTheDocument();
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
    await screen.findByText("Identificação");
    expect(screen.queryByText("Credenciais")).not.toBeInTheDocument();
  });

  it("ask Meta now how the device is, each type on its own route", async () => {
    devices.checkOfficialHealth.mockResolvedValue(makeOfficialDevice());
    const first = render(makeOfficialDevice());
    const official = await panel("device-credentials");
    await userEvent.click(
      official.getByRole("button", { name: "Verificar agora" }),
    );
    await waitFor(() =>
      expect(showSuccess).toHaveBeenCalledWith(
        "Tudo certo: a Meta aceita o token e a conta.",
      ),
    );
    expect(devices.checkOfficialHealth).toHaveBeenCalledWith("o1");
    first.unmount();

    const blocked = makeInstagramDevice({ status: "BLOCKED" });
    devices.checkInstagramHealth.mockResolvedValue(blocked);
    render(makeInstagramDevice());
    const instagram = await panel("device-credentials");
    await userEvent.click(
      instagram.getByRole("button", { name: "Verificar agora" }),
    );
    await waitFor(() =>
      expect(showWarning).toHaveBeenCalledWith(
        "A Meta apontou um problema. Veja o estado do dispositivo.",
      ),
    );
    expect(devices.checkInstagramHealth).toHaveBeenCalledWith(blocked.id);
  });

  it("say how the token is, and point at the one way to renew it", async () => {
    render(
      makeOfficialDevice({
        status: "CREDENTIALS_INVALID",
        statusReason: "permission_missing",
      }),
    );
    const credentials = await panel("device-credentials");
    expect(credentials.getByText("Token inválido")).toBeVisible();
    expect(
      credentials.getByText(/todos os números da mesma conta/),
    ).toBeVisible();
    // No token is typed any more: the login is the only action besides the check.
    expect(credentials.queryByRole("textbox")).toBeNull();
    expect(credentials.queryByLabelText(/token de acesso/i)).toBeNull();
    expect(
      credentials.getAllByRole("button").map((button) => button.textContent),
    ).toEqual(["Verificar agora", "Reconectar"]);
    expect(
      await screen.findByText(
        /O token não tem as permissões necessárias\. Clique em Reconectar/,
      ),
    ).toBeVisible();
    // The alert reconnects too, where it says what is wrong.
    expect(
      document.querySelector('[data-cy="alert-reconnect"]'),
    ).not.toBeNull();
  });

  describe("a new login with Facebook", () => {
    const LOGIN = {
      appId: "123",
      configId: "456",
      graphVersion: "v27.0",
      grant: "code" as const,
    };
    const INSTAGRAM_LOGIN = { ...LOGIN, configId: "789" };
    const SETUP = {
      enabled: true,
      callbackUrl: "https://api.pingo.test/webhook",
      verifyToken: "verify-me",
      fields: ["messages"],
    };
    const relogin = () =>
      document.querySelector<HTMLButtonElement>(
        '[data-cy="credentials-relogin"]',
      );
    const withLogin = () => {
      devices.getOfficialSetup.mockResolvedValue({ ...SETUP, login: LOGIN });
      devices.getInstagramSetup.mockResolvedValue({
        ...SETUP,
        login: INSTAGRAM_LOGIN,
      });
      facebook.loadFacebookSdk.mockResolvedValue({});
      facebook.loadedFacebookSdk.mockReturnValue({});
    };

    it("renews the token of a number, and keeps nothing of the login", async () => {
      withLogin();
      facebook.loginWithFacebook.mockResolvedValue({
        proof: { code: "the-code" },
        whatsapp: null,
      });
      devices.updateOfficialToken.mockResolvedValue(makeOfficialDevice());
      const { queryClient } = render(makeOfficialDevice());
      await panel("device-credentials");
      await waitFor(() => expect(relogin()).toBeEnabled());
      expect(relogin()).toHaveTextContent("Reconectar");

      await userEvent.click(relogin()!);
      await waitFor(() =>
        expect(showSuccess).toHaveBeenCalledWith("Token renovado."),
      );
      expect(facebook.loginWithFacebook).toHaveBeenCalledWith(
        {},
        { configId: "456", grant: "code", whatsapp: true },
      );
      expect(devices.updateOfficialToken).toHaveBeenCalledWith("o1", {
        code: "the-code",
      });
      expect(devices.updateInstagramToken).not.toHaveBeenCalled();
      await waitFor(() =>
        expect(queryClient.getMutationCache().getAll()).toHaveLength(0),
      );
    });

    it("reconnects at any time from the page's header", async () => {
      withLogin();
      facebook.loginWithFacebook.mockResolvedValue({
        proof: { code: "the-code" },
        whatsapp: null,
      });
      devices.updateOfficialToken.mockResolvedValue(makeOfficialDevice());
      // Working, with no alert at all.
      render(makeOfficialDevice({ status: "ACTIVE", tokenExpiresAt: null }));
      const header = await waitFor(() => {
        const button = document.querySelector<HTMLButtonElement>(
          '[data-cy="header-reconnect"]',
        );
        expect(button).toBeEnabled();
        return button!;
      });
      expect(document.querySelector('[data-cy="alert-reconnect"]')).toBeNull();

      await userEvent.click(header);
      await waitFor(() =>
        expect(devices.updateOfficialToken).toHaveBeenCalledWith("o1", {
          code: "the-code",
        }),
      );
    });

    it("reconnects from the alert of a token about to end", async () => {
      withLogin();
      facebook.loginWithFacebook.mockResolvedValue({
        proof: { accessToken: "short" },
        whatsapp: null,
      });
      devices.updateOfficialToken.mockResolvedValue(makeOfficialDevice());
      render(
        makeOfficialDevice({
          tokenExpiresAt: new Date(Date.now() + 10 * 86_400_000).toISOString(),
        }),
      );
      const reconnect = await waitFor(() => {
        const button = document.querySelector<HTMLButtonElement>(
          '[data-cy="alert-reconnect"]',
        );
        expect(button).not.toBeNull();
        return button!;
      });
      await waitFor(() => expect(reconnect).toBeEnabled());

      await userEvent.click(reconnect);
      await waitFor(() =>
        expect(devices.updateOfficialToken).toHaveBeenCalledWith("o1", {
          accessToken: "short",
        }),
      );
      expect(showSuccess).toHaveBeenCalledWith("Token renovado.");
    });

    it("renews the token of an Instagram account with its own login, and no WhatsApp signup", async () => {
      withLogin();
      facebook.loginWithFacebook.mockResolvedValue({
        proof: { code: "the-code" },
        whatsapp: null,
      });
      devices.updateInstagramToken.mockResolvedValue(makeInstagramDevice());
      render(
        makeInstagramDevice({ tokenExpiresAt: "2020-01-01T00:00:00.000Z" }),
      );
      const credentials = await panel("device-credentials");
      expect(credentials.getByText("Token vencido")).toBeVisible();
      expect(credentials.getByText(/só para esta conta/)).toBeVisible();
      await waitFor(() => expect(relogin()).toBeEnabled());
      expect(relogin()).toHaveTextContent("Reconectar");

      await userEvent.click(relogin()!);
      await waitFor(() =>
        expect(showSuccess).toHaveBeenCalledWith("Token renovado."),
      );
      expect(facebook.loginWithFacebook).toHaveBeenCalledWith(
        {},
        { configId: "789", grant: "code", whatsapp: false },
      );
      expect(devices.updateInstagramToken).toHaveBeenCalledWith(
        "i1",
        "the-code",
      );
      expect(devices.updateOfficialToken).not.toHaveBeenCalled();
    });

    it("changes nothing when Meta's window is closed", async () => {
      withLogin();
      facebook.loginWithFacebook.mockResolvedValue(null);
      render(makeOfficialDevice());
      await panel("device-credentials");
      await waitFor(() => expect(relogin()).toBeEnabled());
      await userEvent.click(relogin()!);
      await waitFor(() => expect(relogin()).toBeEnabled());
      expect(devices.updateOfficialToken).not.toHaveBeenCalled();
    });

    it("says so when Meta's login cannot be loaded", async () => {
      withLogin();
      facebook.loadFacebookSdk.mockRejectedValue(new Error("blocked"));
      render(makeOfficialDevice());
      const credentials = await panel("device-credentials");
      expect(
        await credentials.findByText(/O login da Meta não carregou/),
      ).toBeVisible();
      expect(relogin()).toBeDisabled();
    });

    it.each([
      [
        "a number",
        () => makeOfficialDevice(),
        /META_WHATSAPP_SIGNUP_CONFIG_ID/,
      ],
      [
        "an Instagram account",
        () => makeInstagramDevice(),
        /META_INSTAGRAM_SIGNUP_CONFIG_ID/,
      ],
    ])(
      "says so when the server has no login configured for %s",
      async (_, make, text) => {
        devices.getOfficialSetup.mockResolvedValue({ ...SETUP, login: null });
        devices.getInstagramSetup.mockResolvedValue({ ...SETUP, login: null });
        render(make());
        const credentials = await panel("device-credentials");
        expect(await credentials.findByText(text)).toBeVisible();
        expect(relogin()).toBeDisabled();
        expect(facebook.loadFacebookSdk).not.toHaveBeenCalled();
      },
    );
  });

  it("warns of a token that is close to its end", async () => {
    const soon = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
    render(makeOfficialDevice({ tokenExpiresAt: soon }));
    const credentials = await panel("device-credentials");
    expect(
      credentials.getByText(`Token vence em ${formatDateTime(soon)}`),
    ).toHaveAttribute("data-tone", "warning");
    expect(
      await screen.findByText(
        `O token da Meta vence em ${formatDateTime(soon)}`,
      ),
    ).toBeVisible();
  });

  it("say when a token never expires", async () => {
    render(makeOfficialDevice());
    const credentials = await panel("device-credentials");
    expect(credentials.getByText("Token válido · não expira")).toBeVisible();
  });

  it("say until when a token is valid", async () => {
    const until = "2099-06-01T12:00:00.000Z";
    render(makeOfficialDevice({ tokenExpiresAt: until }));
    const credentials = await panel("device-credentials");
    expect(
      credentials.getByText(`Token válido até ${formatDateTime(until)}`),
    ).toBeVisible();
  });
});

describe("deleting", () => {
  it("asks first, then deletes through the device's route and goes back", async () => {
    devices.delete.mockResolvedValue(undefined);
    render(makeOfficialDevice());
    const danger = await panel("device-danger");
    await userEvent.click(
      await danger.findByRole("button", { name: "Excluir" }),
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
