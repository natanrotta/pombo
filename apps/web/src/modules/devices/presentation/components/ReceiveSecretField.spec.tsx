import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import type { Device } from "@/modules/devices/domain/entities/Device";

const devices = vi.hoisted(() => ({ updateWebhooks: vi.fn() }));
vi.mock("@/core/di/repositories", () => ({ repositories: { devices } }));

const { ReceiveSecretField } = await import("./ReceiveSecretField");

const SECRET = `whsec_${"A".repeat(43)}=`;
const render = (hasReceiveSecret = false) =>
  renderWithProviders(
    <ReceiveSecretField device={{ id: "d1", hasReceiveSecret } as Device} />,
  );
const field = () => screen.getByLabelText("Segredo do destino das mensagens");
const click = (name: string) =>
  userEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  vi.resetAllMocks();
  devices.updateWebhooks.mockResolvedValue({ id: "d1" });
});

describe("ReceiveSecretField", () => {
  it("saves only on a click, hides what is typed and then clears it", async () => {
    const { queryClient } = render();
    expect(field()).toHaveAttribute("type", "password");
    await userEvent.type(field(), ` ${SECRET} `);
    expect(devices.updateWebhooks).not.toHaveBeenCalled();

    await click("Salvar segredo");
    expect(devices.updateWebhooks).toHaveBeenCalledWith("d1", {
      onReceiveSecret: SECRET,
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

  it("can only be removed when there is one", async () => {
    const { unmount } = render();
    expect(screen.queryByRole("button", { name: "Remover" })).toBeNull();
    unmount();

    render(true);
    await click("Remover");
    expect(devices.updateWebhooks).toHaveBeenCalledWith("d1", {
      onReceiveSecret: null,
    });
  });
});
