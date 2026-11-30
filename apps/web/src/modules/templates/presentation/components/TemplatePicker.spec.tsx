import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { makeTemplate } from "@/test/factories";
import { renderWithProviders } from "@/test/render";

const repositories = vi.hoisted(() => ({
  templates: { list: vi.fn() },
  official: { uploadMedia: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({ repositories }));

const { TemplatePicker } = await import("./TemplatePicker");

const template = makeTemplate({
  header: "Olá {{1}}",
  footer: "Loja da Ana",
  buttons: ["Ver pedido"],
  variables: [
    { key: "header.1", component: "header", label: "1", example: null },
    { key: "body.1", component: "body", label: "1", example: "Ana" },
    {
      key: "button.0",
      component: "button",
      label: "Ver pedido",
      example: "42",
    },
  ],
});

const onSubmit = vi.fn();
const onClose = vi.fn();
const render = () =>
  renderWithProviders(
    <TemplatePicker
      deviceId="o1"
      isOpen
      onClose={onClose}
      submitLabel="Enviar modelo"
      onSubmit={onSubmit}
    />,
  );
const choose = async (name: RegExp) =>
  userEvent.click(await screen.findByRole("button", { name }));

beforeEach(() => {
  vi.resetAllMocks();
  repositories.templates.list.mockResolvedValue({
    templates: [
      template,
      makeTemplate({ id: "t2", name: "recusado", canSend: false }),
    ],
    sync: null,
  });
});

describe("TemplatePicker", () => {
  it("lists only what can be sent", async () => {
    render();
    await screen.findByText("pedido_enviado");
    expect(screen.queryByText("recusado")).not.toBeInTheDocument();
  });

  it("shows what is being filled in, and asks for what is missing", async () => {
    render();
    await choose(/pedido_enviado/);
    await userEvent.type(
      await screen.findByRole("textbox", { name: "Texto: 1" }),
      "Bia",
    );
    const preview = document.querySelector<HTMLElement>(
      '[data-cy="template-preview"]',
    )!;
    expect(preview).toHaveTextContent("Oi Bia, seu pedido saiu.");
    expect(preview).toHaveTextContent("Olá {{1}}");
    expect(within(preview).getByText("Ver pedido")).toBeInTheDocument();

    await choose(/^Enviar modelo$/);
    expect(screen.getAllByText("Preencha para enviar.")).toHaveLength(2);
    expect(onSubmit).not.toHaveBeenCalled();

    await userEvent.type(
      screen.getByRole("textbox", { name: "Cabeçalho: 1" }),
      "Oi",
    );
    await userEvent.type(
      screen.getByRole("textbox", { name: /Final do link/ }),
      "42",
    );
    await choose(/^Enviar modelo$/);
    expect(onSubmit).toHaveBeenCalledWith({
      template,
      variables: { "header.1": "Oi", "body.1": "Bia", "button.0": "42" },
      headerMedia: null,
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("says at once when a value is too long, and does not send it", async () => {
    repositories.templates.list.mockResolvedValue({
      templates: [makeTemplate()],
      sync: null,
    });
    render();
    await choose(/pedido_enviado/);
    const field = await screen.findByRole("textbox", { name: "Texto: 1" });
    await userEvent.click(field);
    await userEvent.paste("a".repeat(1025));
    expect(screen.getByText("Use até 1024 caracteres.")).toBeInTheDocument();
    await choose(/^Enviar modelo$/);
    expect(onSubmit).not.toHaveBeenCalled();

    await userEvent.type(field, "{Backspace}");
    expect(screen.queryByText(/Use até/)).not.toBeInTheDocument();
    await choose(/^Enviar modelo$/);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("uploads the file of the header", async () => {
    repositories.templates.list.mockResolvedValue({
      templates: [makeTemplate({ headerMedia: "image", variables: [] })],
      sync: null,
    });
    const media = {
      mediaId: "media-1",
      type: "image",
      mimeType: "image/png",
      fileName: "foto.png",
      sizeBytes: 1,
    };
    repositories.official.uploadMedia.mockResolvedValue(media);
    render();
    await choose(/pedido_enviado/);
    await choose(/^Enviar modelo$/);
    expect(await screen.findByRole("alert")).toHaveTextContent("Preencha");

    await userEvent.upload(
      document.querySelector<HTMLInputElement>('input[type="file"]')!,
      new File(["x"], "foto.png", { type: "image/png" }),
    );
    await waitFor(() =>
      expect(screen.getAllByText("foto.png")).toHaveLength(2),
    );
    await choose(/^Enviar modelo$/);
    expect(onSubmit.mock.lastCall?.[0].headerMedia).toEqual(media);
  });

  it("says when there is nothing to send", async () => {
    repositories.templates.list.mockResolvedValue({
      templates: [],
      sync: null,
    });
    render();
    expect(
      await screen.findByText("Nenhum modelo pronto para enviar"),
    ).toBeInTheDocument();
  });
});
