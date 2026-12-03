import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { ActionMenu } from "./ActionMenu";

const items = (onDelete = vi.fn()) => [
  { label: "Editar", onClick: vi.fn() },
  { label: "Excluir", onClick: onDelete, isDanger: true },
];

const openMenu = async (name: string) => {
  await userEvent.click(screen.getByRole("button", { name }));
  return screen.findByRole("menu");
};

describe("ActionMenu", () => {
  it("is named by the caller and runs the chosen item", async () => {
    const onDelete = vi.fn();
    renderWithProviders(
      <ActionMenu items={items(onDelete)} triggerLabel="Ações de Vendas" />,
    );
    await openMenu("Ações de Vendas");
    await userEvent.click(screen.getByRole("menuitem", { name: "Excluir" }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it.each(["top-end", "bottom-end"] as const)(
    "opens on the side it is given (%s), without flipping",
    async (placement) => {
      renderWithProviders(<ActionMenu items={items()} placement={placement} />);
      const menu = await openMenu("Ações");
      expect(menu).toHaveAttribute("data-placement", placement);
    },
  );
});
