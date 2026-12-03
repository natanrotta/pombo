import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";

const devices = vi.hoisted(() => ({ updateWebhooks: vi.fn() }));
vi.mock("@/core/di/repositories", () => ({ repositories: { devices } }));
const { showSuccess } = vi.hoisted(() => ({ showSuccess: vi.fn() }));
vi.mock("@/shared/hooks/useNotify", () => ({
  useNotify: () => ({
    showSuccess,
    showError: vi.fn(),
    showInfo: vi.fn(),
    showWarning: vi.fn(),
  }),
}));

const { WebhookSecretField } = await import("./WebhookSecretField");

const SECRET = `whsec_${"A".repeat(43)}=`;
const render = (isConfigured = false) =>
  renderWithProviders(
    <WebhookSecretField
      deviceId="d1"
      field="onWaitingSecret"
      isConfigured={isConfigured}
      title="Segredo"
      description="Para que serve"
    />,
  );
const field = () => screen.getByLabelText("Segredo", { selector: "input" });
const queryField = () =>
  screen.queryByLabelText("Segredo", { selector: "input" });
const click = (name: string | RegExp) =>
  userEvent.click(screen.getByRole("button", { name }));
const configure = () => click("Configurar · Segredo");

beforeEach(() => {
  vi.resetAllMocks();
  devices.updateWebhooks.mockResolvedValue({ id: "d1" });
});

describe("WebhookSecretField", () => {
  it("is a footer row that says it is optional and not configured, with no field yet", () => {
    render();
    const row = screen.getByRole("heading", { name: /Assinatura/ });
    expect(row).toHaveTextContent("Assinatura (opcional)");
    expect(screen.getByText("Não configurada")).toBeInTheDocument();
    expect(queryField()).toBeNull();
    expect(screen.queryByRole("button", { name: /Remover/ })).toBeNull();
  });

  it("opens the whsec_ field on Configurar, and Cancelar closes and clears it", async () => {
    render();
    await configure();
    expect(field()).toHaveAttribute("placeholder", "whsec_…");
    expect(screen.getByText("Para que serve")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Configurar · Segredo" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Salvar segredo" }),
    ).toBeDisabled();

    await userEvent.type(field(), "whsec_abc");
    await click("Cancelar");
    expect(queryField()).toBeNull();
    expect(devices.updateWebhooks).not.toHaveBeenCalled();

    await configure();
    expect(field()).toHaveValue("");
  });

  it("saves only on a click, hides what is typed and then closes and clears it", async () => {
    const { queryClient } = render();
    await configure();
    expect(field()).toHaveAttribute("type", "password");
    await userEvent.type(field(), ` ${SECRET} `);
    expect(devices.updateWebhooks).not.toHaveBeenCalled();

    await click("Salvar segredo");
    expect(devices.updateWebhooks).toHaveBeenCalledWith("d1", {
      onWaitingSecret: SECRET,
    });
    await waitFor(() => expect(queryField()).toBeNull());
    expect(showSuccess).toHaveBeenCalledWith("Segredo salvo.");
    expect(JSON.stringify(queryClient.getQueryCache().getAll())).not.toContain(
      SECRET,
    );
    expect(
      JSON.stringify(queryClient.getMutationCache().getAll()),
    ).not.toContain(SECRET);
  });

  it("refuses something that is not a secret", async () => {
    render();
    await configure();
    await userEvent.type(field(), "https://openbot.run/hook");
    await click("Salvar segredo");
    expect(
      await screen.findByText(/Cole o segredo inteiro/),
    ).toBeInTheDocument();
    expect(devices.updateWebhooks).not.toHaveBeenCalled();
  });

  it("a saved one says Configurada, with nothing to type, show or copy, only Remover", async () => {
    render(true);
    expect(screen.getByText("Configurada")).toBeInTheDocument();
    expect(screen.queryByText("Não configurada")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(queryField()).toBeNull();
    for (const name of [
      "Configurar · Segredo",
      "Salvar segredo",
      "Mostrar valor",
      /Copiar/,
    ]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }

    await click("Remover · Segredo");
    expect(devices.updateWebhooks).toHaveBeenCalledWith("d1", {
      onWaitingSecret: null,
    });
    await waitFor(() =>
      expect(showSuccess).toHaveBeenCalledWith("Segredo removido."),
    );
  });
});
