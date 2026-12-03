import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { AppDrawer } from "./AppDrawer";

describe("AppDrawer", () => {
  it("renders nothing while closed", () => {
    renderWithProviders(
      <AppDrawer isOpen={false} onClose={() => {}} title="Detalhes">
        corpo
      </AppDrawer>,
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("is a named dialog with its body and footer", async () => {
    renderWithProviders(
      <AppDrawer
        isOpen
        onClose={() => {}}
        title="Detalhes"
        footer={<button type="button">Salvar</button>}
      >
        corpo
      </AppDrawer>,
    );

    const dialog = await screen.findByRole("dialog", { name: "Detalhes" });
    expect(dialog).toHaveTextContent("corpo");
    expect(screen.getByRole("button", { name: "Salvar" })).toBeInTheDocument();
  });

  it("closes from its close button and from Escape", async () => {
    const onClose = vi.fn();
    renderWithProviders(
      <AppDrawer isOpen onClose={onClose} title="Detalhes">
        corpo
      </AppDrawer>,
    );

    await userEvent.click(
      await screen.findByRole("button", { name: "Fechar" }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);

    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
