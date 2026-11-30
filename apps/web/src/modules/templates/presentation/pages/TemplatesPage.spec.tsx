import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  makeOfficialDevice,
  makeTemplate,
  makeWhatsAppDevice,
} from "@/test/factories";
import { renderWithProviders } from "@/test/render";
import type { TemplateSync } from "@/modules/templates/domain/entities/Template";

const repositories = vi.hoisted(() => ({
  devices: { list: vi.fn() },
  templates: { list: vi.fn(), sync: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({ repositories }));

const { TemplatesPage } = await import("./TemplatesPage");

const { devices, templates } = repositories;

const sync = (overrides: Partial<TemplateSync> = {}): TemplateSync => ({
  status: "DONE",
  savedTemplates: 0,
  errorReason: null,
  startedAt: "2026-01-01T12:00:00.000Z",
  finishedAt: "2026-01-01T12:01:00.000Z",
  ...overrides,
});
const render = (entry = "/templates") =>
  renderWithProviders(<TemplatesPage />, { initialEntries: [entry] });

beforeEach(() => {
  vi.resetAllMocks();
  devices.list.mockResolvedValue([
    makeWhatsAppDevice(),
    makeOfficialDevice({ id: "o1", name: "Loja" }),
    makeOfficialDevice({ id: "o2", name: "Suporte" }),
  ]);
  templates.list.mockResolvedValue({
    templates: [
      makeTemplate(),
      makeTemplate({
        id: "t2",
        name: "promo",
        status: "REJECTED",
        rejectedReason: "INVALID_FORMAT",
        canSend: false,
      }),
    ],
    sync: sync(),
  });
});

describe("TemplatesPage", () => {
  it("opens the device of the link, and only offers the official ones", async () => {
    render("/templates?device=o2");
    const device = await screen.findByRole("combobox", {
      name: "Dispositivo oficial",
    });
    expect(device).toHaveValue("o2");
    expect(device).not.toHaveTextContent("Vendas");
    await waitFor(() => expect(templates.list.mock.lastCall?.[0]).toBe("o2"));
  });

  it("filters, and shows why one was rejected", async () => {
    render();
    await screen.findByText("pedido_enviado");
    expect(
      screen.getByText("Motivo da recusa: INVALID_FORMAT"),
    ).toBeInTheDocument();
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Filtrar por status" }),
      "Aprovado",
    );
    expect(screen.queryByText("promo")).not.toBeInTheDocument();
    expect(screen.getByText("pedido_enviado")).toBeInTheDocument();
  });

  it("starts again with few of them after a filter or another device", async () => {
    templates.list.mockResolvedValue({
      templates: Array.from({ length: 30 }, (_, index) =>
        makeTemplate({ id: `t${index}`, name: `modelo_${index}` }),
      ),
      sync: sync(),
    });
    render();
    const showMore = () =>
      screen.findByRole("button", { name: "Mostrar mais (6)" });
    const showAll = async () => {
      await userEvent.click(await showMore());
      expect(screen.getAllByText(/^modelo_/)).toHaveLength(30);
    };

    await showAll();
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Filtrar por status" }),
      "Aprovado",
    );
    await showAll();
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Dispositivo oficial" }),
      "o2",
    );
    expect(await showMore()).toBeInTheDocument();
    expect(screen.getAllByText(/^modelo_/)).toHaveLength(24);
  });

  it("follows an import until it ends", async () => {
    templates.sync.mockResolvedValue(
      sync({ status: "RUNNING", finishedAt: null }),
    );
    render();
    await screen.findByText("pedido_enviado");
    templates.list
      .mockResolvedValueOnce({
        templates: [makeTemplate()],
        sync: sync({ status: "RUNNING", savedTemplates: 120 }),
      })
      .mockResolvedValue({
        templates: [makeTemplate({ id: "t9", name: "novo" })],
        sync: sync(),
      });

    await userEvent.click(
      screen.getByRole("button", { name: "Atualizar modelos" }),
    );
    expect(
      await screen.findByText(/120 modelos salvos até agora/),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("novo", {}, { timeout: 4_000 }),
    ).toBeInTheDocument();
    expect(templates.sync).toHaveBeenCalledWith("o1");
  });

  it("says why an import failed and keeps the templates", async () => {
    templates.list.mockResolvedValue({
      templates: [makeTemplate()],
      sync: sync({ status: "FAILED", errorReason: "auth_invalid" }),
    });
    render();
    expect(await screen.findByText(/acesso à Meta expirou/)).toBeVisible();
    expect(screen.getByText("pedido_enviado")).toBeInTheDocument();
  });

  it("says when there is no official device, and asks for nothing", async () => {
    devices.list.mockResolvedValue([makeWhatsAppDevice()]);
    render();
    expect(
      await screen.findByText("Nenhum dispositivo oficial"),
    ).toBeInTheDocument();
    expect(templates.list).not.toHaveBeenCalled();
  });

  it("is not empty only because it failed to load", async () => {
    templates.list.mockRejectedValue(new Error("offline"));
    render();
    expect(
      await screen.findByText("Não foi possível carregar"),
    ).toBeInTheDocument();
  });

  it("an import never shows up in another device", async () => {
    let answer = (_: TemplateSync) => {};
    templates.sync.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const { queryClient } = render();
    await screen.findByText("pedido_enviado");
    // Remembers what was written, however short.
    const written: unknown[] = [];
    queryClient.getQueryCache().subscribe(({ query }) => {
      if (query.queryKey[2] === "o2") written.push(query.state.data);
    });
    const syncButton = () =>
      screen.getByRole("button", { name: /Atualizar modelos/ });
    await userEvent.click(syncButton());
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Dispositivo oficial" }),
      "o2",
    );
    await screen.findByText("pedido_enviado");
    expect(syncButton()).toBeEnabled();

    const reads = () =>
      templates.list.mock.calls.filter(([id]) => id === "o2").length;
    const before = reads();
    answer(sync({ status: "RUNNING", savedTemplates: 777 }));
    await waitFor(() => expect(queryClient.isMutating()).toBe(0));
    expect(JSON.stringify(written)).not.toContain("777");
    expect(reads()).toBe(before);
    expect(syncButton()).toBeEnabled();
  });
});
