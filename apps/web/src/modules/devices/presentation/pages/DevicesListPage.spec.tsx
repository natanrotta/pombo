import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router-dom";
import { STORAGE_KEYS } from "@/shared/constants/storageKeys";
import {
  makeInstagramDevice,
  makeOfficialDevice,
  makeWhatsAppDevice,
} from "@/test/factories";
import { renderWithProviders } from "@/test/render";
import { formatDateTime } from "@/shared/utils/date";

const { devices, dialog } = vi.hoisted(() => ({
  devices: {
    list: vi.fn(),
    delete: vi.fn(),
    disconnect: vi.fn(),
    connect: vi.fn(),
    getQr: vi.fn(),
    getById: vi.fn(),
    getOfficialSetup: vi.fn(),
    getInstagramSetup: vi.fn(),
  },
  dialog: vi.fn(),
}));
vi.mock("@/core/di/repositories", () => ({ repositories: { devices } }));
// jsdom has no closing animation, so look at what the dialog is given.
vi.mock("@/shared/components/ui/ConfirmDialog", async (importOriginal) => {
  const original =
    await importOriginal<
      typeof import("@/shared/components/ui/ConfirmDialog")
    >();
  return {
    ConfirmDialog: (props: Parameters<typeof original.ConfirmDialog>[0]) => {
      dialog(props);
      return <original.ConfirmDialog {...props} />;
    },
  };
});

const { DevicesListPage } = await import("./DevicesListPage");

const CONNECTED_AT = "2026-12-02T12:30:00.000Z";
const VENDAS = makeWhatsAppDevice({
  id: "d1",
  name: "Vendas",
  identifier: "5511988887777",
  lastConnectedAt: CONNECTED_AT,
});
const SUPORTE = makeWhatsAppDevice({
  id: "d2",
  name: "Suporte",
  status: "DISCONNECTED",
});
const RECEPCAO = makeWhatsAppDevice({
  id: "d3",
  name: "Recepção",
  status: "CONNECTING",
});
const OFICIAL = makeOfficialDevice();
const INSTAGRAM = makeInstagramDevice();
const ALL = [VENDAS, SUPORTE, RECEPCAO, OFICIAL, INSTAGRAM];

function Location() {
  const { pathname, search } = useLocation();
  return <output data-testid="location">{pathname + search}</output>;
}
const render = () =>
  renderWithProviders(
    <>
      <DevicesListPage />
      <Location />
    </>,
  );

const table = () => screen.findByRole("table", { name: "Dispositivos" });
const rowNames = () =>
  screen
    .getAllByRole("row")
    .filter((row) => row.getAttribute("data-cy") === "data-table-row")
    // The avatar's initials are not the name.
    .map((row) => row.querySelector("[title]")?.textContent);
const rowOf = (name: string) =>
  screen
    .getAllByRole("row")
    .find(
      (row) =>
        row.getAttribute("data-cy") === "data-table-row" &&
        row.textContent?.includes(name),
    ) as HTMLElement;
/**
 * The menus are driven by zag: a menu reads `data-state="open"` a frame before
 * it can be used (its focus and its Esc/outside-click layer are set up a frame
 * later). So a menu counts as open only once it holds the focus, and as
 * closed only once it is gone or says so; one menu at a time, because a click
 * while another is open only closes that one.
 */
const openMenus = () =>
  document.querySelectorAll<HTMLElement>('[role="menu"][data-state="open"]');
const closeOpenMenu = async () => {
  const [open] = openMenus();
  if (!open) return;
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(openMenus()).toHaveLength(0), { timeout: 3_000 });
};
/** The menu this row's button opens, found by the button's `aria-controls`. */
const openMenuOf = async (name: string) => {
  const trigger = await screen.findByRole("button", {
    name: `Ações de ${name}`,
  });
  await closeOpenMenu();
  await userEvent.click(trigger);
  return waitFor(
    () => {
      const menu = document.getElementById(
        trigger.getAttribute("aria-controls") ?? "",
      );
      expect(menu).toHaveAttribute("data-state", "open");
      expect(menu).toContainElement(document.activeElement as HTMLElement);
      return menu as HTMLElement;
    },
    { timeout: 3_000 },
  );
};
const pick = async (filter: RegExp, option: string) => {
  await userEvent.click(screen.getByRole("button", { name: filter }));
  await userEvent.click(
    await screen.findByRole("menuitemradio", { name: option }),
  );
};

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  devices.list.mockResolvedValue(ALL);
  devices.delete.mockResolvedValue(undefined);
  devices.getById.mockImplementation((id: string) =>
    Promise.resolve(ALL.find((device) => device.id === id)),
  );
  devices.getOfficialSetup.mockResolvedValue({ enabled: true });
  devices.getInstagramSetup.mockResolvedValue({ enabled: true });
});

describe("DevicesListPage", () => {
  it("lists the devices in six columns", async () => {
    render();
    await table();
    expect(
      screen.getAllByRole("columnheader").map((header) => header.textContent),
    ).toEqual([
      "Dispositivo",
      "Status",
      "Canal",
      "Número / conta",
      "Conectado desde",
      "Validade do token",
    ]);

    const vendas = within(await waitFor(() => rowOf("Vendas")));
    expect(vendas.getByText("Conectado")).toBeInTheDocument();
    expect(vendas.getByRole("img", { name: "WhatsApp" })).toBeInTheDocument();
    expect(vendas.getByText(/98888-7777/)).toBeInTheDocument();
    expect(vendas.getByText(/02\/12\/2026/)).toBeInTheDocument();

    // Not connected now: no "since", and no number before it is paired.
    const suporte = within(rowOf("Suporte"));
    expect(suporte.getByText("Desconectado")).toBeInTheDocument();
    // And a QR number has no token.
    expect(suporte.getAllByText("—")).toHaveLength(3);

    expect(
      within(rowOf("Loja no Instagram")).getByText("@loja.da.ana"),
    ).toBeInTheDocument();
    expect(
      within(rowOf("Oficial")).getByText("+55 11 99999-0000"),
    ).toBeInTheDocument();
  });

  it("says when the token of Meta ends, and marks one close to its end", async () => {
    const day = 24 * 60 * 60 * 1000;
    const at = (days: number) =>
      new Date(Date.now() + days * day).toISOString();
    const expiry = (name: string) =>
      rowOf(name).querySelector<HTMLElement>(
        '[data-cy="device-token-expiry"]',
      )!;
    devices.list.mockResolvedValue([
      VENDAS,
      makeOfficialDevice({
        id: "o-far",
        name: "Longe",
        tokenExpiresAt: at(40),
      }),
      makeOfficialDevice({
        id: "o-near",
        name: "Perto",
        tokenExpiresAt: at(5),
      }),
      makeOfficialDevice({
        id: "o-past",
        name: "Vencido",
        tokenExpiresAt: at(-1),
      }),
      makeInstagramDevice({ tokenExpiresAt: null }),
    ]);
    render();
    await table();
    await waitFor(() => rowOf("Longe"));

    expect(expiry("Longe")).toHaveTextContent(formatDateTime(at(40)));
    expect(expiry("Longe")).toHaveAttribute("data-tone", "ok");
    expect(expiry("Perto")).toHaveTextContent(formatDateTime(at(5)));
    expect(expiry("Perto")).toHaveAttribute("data-tone", "warning");
    expect(expiry("Vencido")).toHaveTextContent(formatDateTime(at(-1)));
    expect(expiry("Vencido")).toHaveAttribute("data-tone", "error");
    expect(expiry("Loja no Instagram")).toHaveTextContent("Não expira");
    expect(expiry("Vendas")).toHaveTextContent("—");
  });

  it("opens a device from its row", async () => {
    render();
    await table();
    await userEvent.click(await waitFor(() => rowOf("Oficial")));
    expect(screen.getByTestId("location")).toHaveTextContent("/devices/o1");
  });

  it("splits the list by type, and remembers it", async () => {
    render();
    await table();
    expect(screen.queryAllByRole("rowgroup")).toHaveLength(0);

    await userEvent.click(screen.getByRole("radio", { name: "Por tipo" }));
    const groups = screen.getAllByRole("rowgroup");
    expect(groups.map((group) => group.getAttribute("aria-label"))).toEqual([
      "WhatsApp",
      "WhatsApp · API oficial",
      "Instagram",
    ]);
    expect(within(groups[0]).getAllByRole("row")).toHaveLength(4);
    expect(localStorage.getItem(STORAGE_KEYS.devicesView)).toBe("grouped");

    await userEvent.click(screen.getByRole("radio", { name: "Lista" }));
    expect(screen.queryAllByRole("rowgroup")).toHaveLength(0);
  });

  it("finds a device by name or by number", async () => {
    render();
    await table();
    const search = screen.getByRole("textbox", { name: "Buscar dispositivo" });

    await userEvent.type(search, "recep");
    await waitFor(() => expect(rowNames()).toEqual(["Recepção"]));

    await userEvent.clear(search);
    await userEvent.type(search, "98888 7777");
    await waitFor(() => expect(rowNames()).toEqual(["Vendas"]));
  });

  it("filters by channel and by status together, and clears them", async () => {
    render();
    await table();

    await pick(/^Canal:/, "WhatsApp");
    await waitFor(() =>
      expect(rowNames()).toEqual(["Vendas", "Suporte", "Recepção"]),
    );

    // Connecting is not connected yet.
    await pick(/^Status:/, "Desconectados");
    await waitFor(() => expect(rowNames()).toEqual(["Suporte", "Recepção"]));
    expect(
      screen.getByRole("button", { name: "Canal: WhatsApp" }),
    ).toHaveAttribute("data-active", "true");

    await pick(/^Canal:/, "Instagram");
    expect(
      await screen.findByText("Nenhum dispositivo com esses filtros."),
    ).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("button", { name: "Limpar filtros" }),
    );
    await waitFor(() => expect(rowNames()).toHaveLength(5));
  });

  it("opens the menu of the last two rows upward", async () => {
    render();
    await table();
    expect(await openMenuOf("Vendas")).toHaveAttribute(
      "data-placement",
      "bottom-end",
    );
    expect(await openMenuOf("Oficial")).toHaveAttribute(
      "data-placement",
      "top-end",
    );
    expect(await openMenuOf("Loja no Instagram")).toHaveAttribute(
      "data-placement",
      "top-end",
    );
  });

  it("counts the last rows within each group", async () => {
    localStorage.setItem(STORAGE_KEYS.devicesView, "grouped");
    render();
    await table();
    // Suporte is next to last of WhatsApp's three; Oficial is alone.
    expect(await openMenuOf("Suporte")).toHaveAttribute(
      "data-placement",
      "top-end",
    );
    expect(await openMenuOf("Oficial")).toHaveAttribute(
      "data-placement",
      "bottom-end",
    );
  });

  it("offers what each channel can do", async () => {
    render();
    await table();
    let menu = within(await openMenuOf("Vendas"));
    expect(
      menu.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual(["Editar", "Desconectar", "Testar envio", "Excluir"]);

    menu = within(await openMenuOf("Suporte"));
    expect(menu.getByRole("menuitem", { name: "Conectar" })).toBeVisible();

    // Instagram has no session, but has its Sandbox.
    menu = within(await openMenuOf("Loja no Instagram"));
    expect(
      menu.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual(["Editar", "Testar envio", "Excluir"]);
  });

  it("disconnects a number once, however often it is asked", async () => {
    devices.disconnect.mockReturnValue(new Promise(() => {}));
    render();
    await table();
    await openMenuOf("Vendas");
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Desconectar" }),
    );
    await waitFor(() => expect(devices.disconnect).toHaveBeenCalledWith("d1"));

    const menu = within(await openMenuOf("Vendas"));
    const item = menu.getByRole("menuitem", { name: "Desconectar" });
    expect(item).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(item);
    expect(devices.disconnect).toHaveBeenCalledTimes(1);
  });

  it("connects a number with the pairing QR, right from the list", async () => {
    devices.connect.mockResolvedValue({ id: "d2", status: "CONNECTING" });
    devices.getQr.mockResolvedValue({ status: "CONNECTING", qr: null });
    render();
    await table();
    await openMenuOf("Suporte");
    await userEvent.click(screen.getByRole("menuitem", { name: "Conectar" }));

    expect(
      await screen.findByRole("dialog", { name: "Conectar dispositivo" }),
    ).toBeInTheDocument();
    await waitFor(() => expect(devices.connect).toHaveBeenCalledWith("d2"));
    expect(screen.getByTestId("location")).toHaveTextContent(/^\/$/);
  });

  it("tests a send on the device's Sandbox tab", async () => {
    render();
    await table();
    await openMenuOf("Vendas");
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Testar envio" }),
    );
    expect(screen.getByTestId("location")).toHaveTextContent(
      /^\/devices\/d1\?tab=sandbox$/,
    );
  });

  describe("delete", () => {
    const askToDelete = async (name: string) => {
      await openMenuOf(name);
      await userEvent.click(screen.getByRole("menuitem", { name: "Excluir" }));
      return within(await screen.findByRole("alertdialog"));
    };

    it("asks first, and a cancel deletes nothing", async () => {
      render();
      await table();
      const confirm = await askToDelete("Suporte");
      expect(confirm.getByText("Excluir Suporte?")).toBeInTheDocument();
      expect(confirm.getByText(/Não dá para desfazer/)).toBeInTheDocument();

      await userEvent.click(confirm.getByRole("button", { name: "Cancelar" }));
      await waitFor(() =>
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
      );
      expect(devices.delete).not.toHaveBeenCalled();
      expect(rowOf("Suporte")).toBeDefined();
    });

    it("deletes on confirm, by the route of its type", async () => {
      render();
      await table();
      const confirm = await askToDelete("Oficial");
      expect(devices.delete).not.toHaveBeenCalled();
      dialog.mockClear();
      const confirmButton = confirm.getByRole("button", { name: "Excluir" });
      await userEvent.click(confirmButton);

      await waitFor(() =>
        expect(devices.delete).toHaveBeenCalledWith(
          expect.objectContaining({ id: "o1", type: "WHATSAPP_OFFICIAL" }),
        ),
      );
      // A second click while the dialog goes away deletes nothing more.
      fireEvent.click(confirmButton);
      expect(devices.delete).toHaveBeenCalledTimes(1);
      // The name stays in the title while the dialog goes away.
      const closing = dialog.mock.calls
        .map(([props]) => props)
        .filter(({ isOpen }) => !isOpen);
      expect(closing).not.toHaveLength(0);
      for (const { title } of closing) expect(title).toBe("Excluir Oficial?");
    });
  });

  it("invites to add the first device", async () => {
    devices.list.mockResolvedValue([]);
    render();
    expect(
      await screen.findByText("Nenhum dispositivo ainda"),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getAllByRole("button", { name: "Novo dispositivo" })[1],
    );
    expect(
      await screen.findByRole("dialog", { name: "Novo dispositivo" }),
    ).toBeInTheDocument();
  });

  it("says when the list could not load, and retries", async () => {
    devices.list.mockRejectedValueOnce(new Error("offline"));
    render();
    await userEvent.click(
      await screen.findByRole("button", { name: "Tentar novamente" }),
    );
    expect(await table()).toBeInTheDocument();
  });
});
