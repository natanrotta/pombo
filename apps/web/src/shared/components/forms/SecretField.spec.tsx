import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { SecretField } from "./SecretField";

describe("SecretField", () => {
  it("hides the value until the eye is pressed, and hides it again", async () => {
    renderWithProviders(<SecretField label="Segredo" value="whsec_123" />);
    const input = screen.getByLabelText("Segredo");

    expect(input).toHaveAttribute("type", "password");
    expect(input).toHaveAttribute("autocomplete", "off");

    await userEvent.click(
      screen.getByRole("button", { name: "Mostrar valor" }),
    );
    expect(input).toHaveAttribute("type", "text");
    expect(
      screen.getByRole("button", { name: "Ocultar valor" }),
    ).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(
      screen.getByRole("button", { name: "Ocultar valor" }),
    );
    expect(input).toHaveAttribute("type", "password");
  });

  it("is named by ariaLabel when a heading above stands for its label", () => {
    renderWithProviders(
      <SecretField ariaLabel="Segredo do destino" value="" />,
    );
    expect(screen.getByLabelText("Segredo do destino")).toHaveAttribute(
      "type",
      "password",
    );
  });

  it("hands every keystroke to the caller", async () => {
    const onChange = vi.fn();
    renderWithProviders(
      <SecretField label="Segredo" value="" onChange={onChange} />,
    );

    await userEvent.type(screen.getByLabelText("Segredo"), "a");

    expect(onChange).toHaveBeenCalledWith("a");
  });

  it("shows the error in place of the help", () => {
    renderWithProviders(
      <SecretField
        label="Segredo"
        value=""
        helperText="Ajuda"
        error="Obrigatório"
      />,
    );

    expect(screen.getByText("Obrigatório")).toBeInTheDocument();
    expect(screen.queryByText("Ajuda")).not.toBeInTheDocument();
  });
});
