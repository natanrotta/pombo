import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { Tag } from "./Tag";

describe("Tag", () => {
  it("has no remove button unless it can be removed", () => {
    renderWithProviders(<Tag>Oficial</Tag>);

    expect(screen.getByText("Oficial")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("removes itself through a named button", async () => {
    const onRemove = vi.fn();
    renderWithProviders(<Tag onRemove={onRemove}>Oficial</Tag>);

    await userEvent.click(
      screen.getByRole("button", { name: "Remover Oficial" }),
    );

    expect(onRemove).toHaveBeenCalledOnce();
  });

  it("takes the caller's name for the button", () => {
    renderWithProviders(
      <Tag onRemove={() => {}} removeLabel="Tirar o filtro Oficial">
        Oficial
      </Tag>,
    );

    expect(
      screen.getByRole("button", { name: "Tirar o filtro Oficial" }),
    ).toBeInTheDocument();
  });
});
