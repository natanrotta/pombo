import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router-dom";
import {
  makeAccountTemplate,
  makeOfficialDevice,
  makeWhatsAppDevice,
} from "@/test/factories";
import { renderWithProviders } from "@/test/render";
import type { TemplateSync } from "@/modules/templates/domain/entities/Template";

const repositories = vi.hoisted(() => ({
  devices: { list: vi.fn() },
  templates: { list: vi.fn(), listForAccount: vi.fn(), syncAccount: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({ repositories }));

const { TemplatesPage } = await import("./TemplatesPage");

const { devices, templates } = repositories;

const sync = (overrides: Partial<TemplateSync> = {}): TemplateSync => ({
  status: "DONE",
  savedTemplates: 3,
  errorReason: null,
  startedAt: "2026-01-01T12:00:00.000Z",
  finishedAt: "2026-01-01T12:01:00.000Z",
  ...overrides,
});

const ORDER = makeAccountTemplate({
  id: "t1",
  name: "pedido_enviado",
  recentSends: 120,
});
const PROMO = makeAccountTemplate({
  id: "t2",
  name: "promo_natal",
  category: "MARKETING",
  language: "en_US",
  status: "REJECTED",
  rejectedReason: "INVALID_FORMAT",
  canSend: false,
  body: "Natal com desconto",
  variables: [],
  metaTemplateId: "9002",
  recentSends: 30,
});
const CODE = makeAccountTemplate({
  id: "t3",
  name: "codigo",
  category: "AUTHENTICATION",
  status: "PENDING",
  canSend: false,
  body: "Seu código",
  variables: [],
  wabaId: "200",
  deviceIds: ["o2"],
});

function Location() {
  const { pathname, search } = useLocation();
  return <output data-testid="location">{pathname + search}</output>;
}
const render = (entry = "/templates") =>
  renderWithProviders(
    <>
      <TemplatesPage />
      <Location />
    </>,
    { initialEntries: [entry] },
  );

const table = () => screen.findByRole("table", { name: "Modelos" });
const NAMES = ["pedido_enviado", "promo_natal", "codigo", "novo"];
const rowNames = () =>
  screen
    .getAllByRole("row")
    .filter((row) => row.getAttribute("data-cy") === "data-table-row")
    .map((row) => NAMES.find((name) => row.textContent?.includes(name)));
const pick = async (filter: RegExp, option: string | RegExp) => {
  await userEvent.click(screen.getByRole("button", { name: filter }));
  await userEvent.click(
    await screen.findByRole("menuitemradio", { name: option }),
  );
};
const rowOf = (name: string) =>
  screen
    .getAllByRole("row")
    .find(
      (row) =>
        row.getAttribute("data-cy") === "data-table-row" &&
        row.textContent?.includes(name),
    ) as HTMLElement;

let open: MockInstance<Parameters<Window["open"]>, ReturnType<Window["open"]>>;

beforeEach(() => {
  vi.resetAllMocks();
  open = vi.spyOn(window, "open").mockReturnValue(null);
  devices.list.mockResolvedValue([
    makeWhatsAppDevice(),
    makeOfficialDevice({ id: "o1", name: "Loja" }),
    makeOfficialDevice({ id: "o2", name: "Suporte" }),
  ]);
  templates.listForAccount.mockResolvedValue({
    templates: [ORDER, PROMO, CODE],
    truncated: false,
    sync: sync(),
  });
});

afterEach(() => open.mockRestore());

describe("TemplatesPage", () => {
  it("lists the templates of every official device, with their sends", async () => {
    render();
    await table();
    expect(templates.listForAccount).toHaveBeenCalledWith(
      null,
      expect.anything(),
    );
    const row = rowOf("pedido_enviado");
    // The text with Meta's example in its variable.
    expect(row).toHaveTextContent("Oi Ana, seu pedido saiu.");
    expect(row).toHaveTextContent("Utilidade");
    expect(row).toHaveTextContent("pt_BR");
    expect(row).toHaveTextContent("Aprovado");
    expect(row).toHaveTextContent("120");
    expect(rowOf("promo_natal")).toHaveTextContent("Recusado");
    expect(rowOf("codigo")).toHaveTextContent("Em análise");
  });

  it("narrows to the device of the link, and to another one", async () => {
    render("/templates?device=o2");
    await table();
    expect(templates.listForAccount).toHaveBeenCalledWith(
      "o2",
      expect.anything(),
    );
    expect(
      screen.getByRole("heading", { name: "Suporte" }),
    ).toBeInTheDocument();

    await pick(/^Dispositivo/, "Loja");
    await waitFor(() =>
      expect(templates.listForAccount).toHaveBeenLastCalledWith(
        "o1",
        expect.anything(),
      ),
    );
    expect(screen.getByTestId("location")).toHaveTextContent(
      "/templates?device=o1",
    );
    await pick(/^Dispositivo/, "Todos os dispositivos");
    expect(screen.getByTestId("location")).toHaveTextContent(/^\/templates$/);
  });

  it("does not offer a device that is not official", async () => {
    render("/templates?device=w1");
    await table();
    expect(templates.listForAccount).toHaveBeenCalledWith(
      null,
      expect.anything(),
    );
    await userEvent.click(screen.getByRole("button", { name: /^Dispositivo/ }));
    expect(
      await screen.findByRole("menuitemradio", { name: "Loja" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("menuitemradio", { name: "Vendas" }),
    ).not.toBeInTheDocument();
  });

  it("filters by status, category and language, and searches", async () => {
    render();
    await table();

    await pick(/^Status/, "Recusados");
    expect(rowNames()).toEqual(["promo_natal"]);
    await pick(/^Status/, "Todos");

    await pick(/^Categoria/, "Autenticação · 1");
    expect(rowNames()).toEqual(["codigo"]);
    await pick(/^Categoria/, "Todas");

    await pick(/^Idioma/, /\(en_US\)$/);
    expect(rowNames()).toEqual(["promo_natal"]);
    await pick(/^Idioma/, "Todos");

    await userEvent.type(
      screen.getByRole("textbox", { name: "Buscar modelo" }),
      "DESCONTO",
    );
    await waitFor(() => expect(rowNames()).toEqual(["promo_natal"]));
  });

  it("says when nothing matches, and clears the filters", async () => {
    render();
    await table();
    await userEvent.type(
      screen.getByRole("textbox", { name: "Buscar modelo" }),
      "nada disso",
    );
    expect(
      await screen.findByText("Nenhum modelo encontrado"),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Limpar filtros" }),
    );
    await waitFor(() => expect(rowNames()).toHaveLength(3));
    expect(screen.getByRole("textbox", { name: "Buscar modelo" })).toHaveValue(
      "",
    );
  });

  it("splits the list by category", async () => {
    render();
    await table();
    expect(screen.queryAllByRole("rowgroup")).toHaveLength(0);

    await userEvent.click(screen.getByRole("radio", { name: "Por categoria" }));
    const groups = screen.getAllByRole("rowgroup");
    expect(groups.map((group) => group.getAttribute("aria-label"))).toEqual([
      "Utilidade · 1",
      "Marketing · 1",
      "Autenticação · 1",
    ]);
    expect(within(groups[1]!).getByText("promo_natal")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "Lista" }));
    expect(screen.queryAllByRole("rowgroup")).toHaveLength(0);
  });

  describe("the sync", () => {
    // Just started: one older than a few minutes is not followed.
    const running = (savedTemplates: number) =>
      sync({
        status: "RUNNING",
        savedTemplates,
        startedAt: new Date().toISOString(),
        finishedAt: null,
      });

    it("says when it ran, and follows a new one until it ends", async () => {
      templates.syncAccount.mockResolvedValue(running(0));
      render();
      await table();
      expect(screen.getByText(/^Sincronizado em/)).toBeInTheDocument();

      templates.listForAccount
        .mockResolvedValueOnce({
          templates: [ORDER],
          sync: running(120),
        })
        .mockResolvedValue({
          templates: [ORDER, makeAccountTemplate({ id: "t9", name: "novo" })],
          sync: sync(),
        });
      const button = screen.getByRole("button", {
        name: "Sincronizar modelos",
      });
      await userEvent.click(button);
      expect(templates.syncAccount).toHaveBeenCalledWith(null);
      expect(
        await screen.findByText(/120 modelos salvos até agora/),
      ).toBeInTheDocument();
      expect(button).toBeDisabled();
      expect(
        await screen.findByText("novo", {}, { timeout: 4_000 }),
      ).toBeInTheDocument();
      expect(button).toBeEnabled();
    });

    it("stops following one that runs for too long, and says so", async () => {
      templates.listForAccount.mockResolvedValue({
        templates: [ORDER],
        truncated: false,
        sync: sync({
          status: "RUNNING",
          savedTemplates: 40,
          startedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
          finishedAt: null,
        }),
      });
      render();
      await table();
      expect(
        screen.getByText("Está demorando mais que o esperado"),
      ).toBeInTheDocument();
      // Asks again how it is.
      expect(
        screen.getByRole("button", { name: "Sincronizar modelos" }),
      ).toBeEnabled();
      await new Promise((resolve) => setTimeout(resolve, 2_500));
      expect(templates.listForAccount).toHaveBeenCalledTimes(1);
    });

    it("syncs only the WABA of the device in view", async () => {
      templates.syncAccount.mockResolvedValue(sync());
      render("/templates?device=o2");
      await table();
      await userEvent.click(
        screen.getByRole("button", { name: "Sincronizar modelos" }),
      );
      expect(templates.syncAccount).toHaveBeenCalledWith("o2");
    });

    it("says why it failed, and keeps the templates", async () => {
      templates.listForAccount.mockResolvedValue({
        templates: [ORDER],
        sync: sync({ status: "FAILED", errorReason: "auth_invalid" }),
      });
      render();
      await table();
      expect(screen.getAllByText("A sincronização falhou")).not.toHaveLength(0);
      expect(screen.getByText(/acesso à Meta expirou/)).toBeVisible();
      expect(rowNames()).toEqual(["pedido_enviado"]);
    });

    it("offers it when nothing was imported yet", async () => {
      templates.listForAccount.mockResolvedValue({ templates: [], sync: null });
      templates.syncAccount.mockResolvedValue(sync({ status: "RUNNING" }));
      render();
      expect(
        await screen.findByText("Nenhum modelo por aqui"),
      ).toBeInTheDocument();
      expect(screen.getByText("Ainda não sincronizado")).toBeInTheDocument();
      await userEvent.click(
        screen.getByRole("button", { name: "Sincronizar" }),
      );
      expect(templates.syncAccount).toHaveBeenCalledWith(null);
    });
  });

  it("says when it shows only the first templates, and how to see the rest", async () => {
    templates.listForAccount.mockResolvedValue({
      templates: [ORDER],
      truncated: true,
      sync: sync(),
    });
    render();
    await table();
    expect(
      screen.getByText("Mostrando os primeiros 2.000 modelos"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Filtre por dispositivo para ver os demais."),
    ).toBeInTheDocument();
  });

  it("does not say so when it shows them all", async () => {
    render();
    await table();
    expect(
      screen.queryByText(/Mostrando os primeiros/),
    ).not.toBeInTheDocument();
  });

  it("is not empty only because it failed to load", async () => {
    templates.listForAccount.mockRejectedValue(new Error("offline"));
    render();
    expect(
      await screen.findByText("Não foi possível carregar"),
    ).toBeInTheDocument();
  });

  it("says when there is no official device, and asks for nothing", async () => {
    devices.list.mockResolvedValue([makeWhatsAppDevice()]);
    render();
    expect(
      await screen.findByText("Nenhum dispositivo oficial"),
    ).toBeInTheDocument();
    expect(templates.listForAccount).not.toHaveBeenCalled();
  });

  it("makes new templates in Meta's manager, in a new tab", async () => {
    render("/templates?device=o1");
    await table();
    templates.listForAccount.mockResolvedValue({
      templates: [ORDER],
      sync: sync(),
    });
    await userEvent.click(screen.getByRole("button", { name: "Novo modelo" }));
    expect(open).toHaveBeenCalledWith(
      expect.stringMatching(/^https:\/\/business\.facebook\.com\/wa\/manage\//),
      "_blank",
      "noopener,noreferrer",
    );
  });

  it("opens the rules of Meta in a drawer", async () => {
    render();
    await table();
    await userEvent.click(
      screen.getByRole("button", { name: "Regras dos modelos" }),
    );
    const drawer = await screen.findByRole("dialog", {
      name: "Regras dos modelos",
    });
    expect(within(drawer).getByText("Fora da janela de 24 h")).toBeVisible();
    expect(
      within(drawer).getByText(/Use \{\{1\}\}, \{\{2\}\} em sequência/),
    ).toBeInTheDocument();
    expect(within(drawer).getByText("1.024 caracteres")).toBeInTheDocument();

    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Regras dos modelos" }),
      ).not.toBeInTheDocument(),
    );
  });

  describe("a template", () => {
    const openRow = async (name: string) => {
      await table();
      await userEvent.click(rowOf(name));
      return screen.findByRole("dialog", { name });
    };

    it("previews what is typed in its variables", async () => {
      render();
      const dialog = await openRow("pedido_enviado");
      const preview = within(dialog).getByRole("region", {
        name: "Prévia no celular",
      });
      expect(preview).toHaveTextContent("Oi Ana, seu pedido saiu.");

      await userEvent.type(
        within(dialog).getByRole("textbox", { name: "Texto: 1" }),
        "Bia",
      );
      expect(preview).toHaveTextContent("Oi Bia, seu pedido saiu.");

      await userEvent.click(
        within(preview).getByRole("radio", { name: "Variáveis" }),
      );
      expect(preview).toHaveTextContent("Oi {{1}}, seu pedido saiu.");
      // Its number, and who sends it in the preview.
      expect(within(dialog).getAllByText("Loja")).toHaveLength(2);
    });

    it("an approved one is tested in the Sandbox of its device", async () => {
      render();
      const dialog = await openRow("pedido_enviado");
      expect(
        within(dialog).queryByRole("button", { name: "Editar na Meta" }),
      ).not.toBeInTheDocument();
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Testar no sandbox" }),
      );
      expect(screen.getByTestId("location")).toHaveTextContent(
        "/devices/o1?tab=sandbox&template=t1",
      );
    });

    it("any other is fixed at Meta, and says why it was rejected", async () => {
      render();
      const dialog = await openRow("promo_natal");
      expect(
        within(dialog).getByText("Motivo da recusa: INVALID_FORMAT"),
      ).toBeInTheDocument();
      expect(
        within(dialog).queryByRole("button", { name: "Testar no sandbox" }),
      ).not.toBeInTheDocument();
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Editar na Meta" }),
      );
      expect(open).toHaveBeenCalledWith(
        "https://business.facebook.com/wa/manage/template-details/?waba_id=100&id=9002",
        "_blank",
        "noopener,noreferrer",
      );
    });
  });
});
