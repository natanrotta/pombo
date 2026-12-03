import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";

const devices = vi.hoisted(() => ({ updateWebhooks: vi.fn() }));
vi.mock("@/core/di/repositories", () => ({ repositories: { devices } }));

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
const click = (name: string) =>
  userEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  vi.resetAllMocks();
  devices.updateWebhooks.mockResolvedValue({ id: "d1" });
});

describe("WebhookSecretField", () => {
  it("saves only on a click, hides what is typed and then clears it", async () => {
    const { queryClient } = render();
    expect(field()).toHaveAttribute("type", "password");
    await userEvent.type(field(), ` ${SECRET} `);
    expect(devices.updateWebhooks).not.toHaveBeenCalled();

    await click("Salvar segredo");
    expect(devices.updateWebhooks).toHaveBeenCalledWith("d1", {
      onWaitingSecret: SECRET,
    });
    await waitFor(() => expect(field()).toHaveValue(""));
    expect(JSON.stringify(queryClient.getQueryCache().getAll())).not.toContain(
      SECRET,
    );
  });

  it("refuses something that is not a secret", async () => {
    render();
    await userEvent.type(field(), "https://openbot.run/hook");
    await click("Salvar segredo");
    expect(
      await screen.findByText(/Cole o segredo inteiro/),
    ).toBeInTheDocument();
    expect(devices.updateWebhooks).not.toHaveBeenCalled();
  });

  it("has nothing to remove before one is saved", () => {
    render();
    expect(field()).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Remover" })).toBeNull();
  });

  it("shows a saved one only as a mask, with nothing to type, show or copy", async () => {
    render(true);
    const saved = screen.getByRole("group", { name: "Segredo" });
    expect(saved).toHaveTextContent(`whsec_${"•".repeat(24)}`);
    expect(saved).toHaveTextContent("Salvo");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(
      screen.queryByLabelText("Segredo", { selector: "input" }),
    ).toBeNull();
    for (const name of ["Salvar segredo", "Mostrar valor", /Copiar/]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }

    await click("Remover");
    expect(devices.updateWebhooks).toHaveBeenCalledWith("d1", {
      onWaitingSecret: null,
    });
  });
});
