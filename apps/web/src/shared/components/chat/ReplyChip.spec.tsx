import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { ReplyChip } from "./ReplyChip";

describe("ReplyChip", () => {
  it("names who is answered: them, us, or nobody known", () => {
    const { rerender } = renderWithProviders(
      <ReplyChip
        author="Ana"
        text="Qual o preço?"
        fromMe={false}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText("Respondendo a Ana")).toBeInTheDocument();
    expect(screen.getByText("Qual o preço?")).toBeInTheDocument();

    rerender(
      <ReplyChip author={null} text="R$ 10" fromMe onCancel={vi.fn()} />,
    );
    expect(screen.getByText("Respondendo a você")).toBeInTheDocument();

    rerender(
      <ReplyChip author={null} text="Foto" fromMe={false} onCancel={vi.fn()} />,
    );
    expect(screen.getByText("Respondendo a uma mensagem")).toBeInTheDocument();
  });

  it("is dropped by its button", async () => {
    const onCancel = vi.fn();
    renderWithProviders(
      <ReplyChip author="Ana" text="oi" fromMe={false} onCancel={onCancel} />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Cancelar resposta" }),
    );
    expect(onCancel).toHaveBeenCalledOnce();
  });
});
