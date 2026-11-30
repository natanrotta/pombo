import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { ConnectionGuide } from "./ConnectionGuide";

describe("ConnectionGuide", () => {
  it("has one copy button for each field, with the new token in its own", () => {
    renderWithProviders(<ConnectionGuide token="pgo_new" />);
    for (const name of [
      "Copiar: URL do servidor",
      "Copiar: Cabeçalhos → Chave",
      "Copiar: Cabeçalhos → Valor",
    ]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    expect(screen.getByText("Authorization")).toBeInTheDocument();
    expect(screen.getByText("Bearer pgo_new")).toBeInTheDocument();
    expect(screen.getByText(/\/api\/mcp$/)).not.toHaveTextContent("pgo_");
  });

  it("shows only the steps of the chosen app", async () => {
    renderWithProviders(<ConnectionGuide />);
    await userEvent.click(screen.getByRole("button", { name: /Claude Code/ }));
    expect(screen.getByRole("button", { name: /Claude Code/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      screen.getByText(/claude mcp add .*pgo_YOUR_TOKEN/),
    ).toBeInTheDocument();
    expect(screen.queryByText("Authorization")).not.toBeInTheDocument();
  });

  it("takes Executor users to an app made from scratch", async () => {
    renderWithProviders(<ConnectionGuide token="pgo_new" />);
    await userEvent.click(screen.getByRole("button", { name: /Executor/ }));
    expect(screen.getByText(/publicado com HTTPS.*Full access/)).toBeVisible();
    expect(
      screen.getByText(/From scratch.*Não use From an MCP server/),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Copiar: Texto para o Executor" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/mcpRouter/)).not.toHaveTextContent("pgo_");
    expect(screen.getByText("pgo_new")).toBeInTheDocument();
    expect(screen.getByText(/nunca no chat/)).toBeVisible();
    expect(screen.queryByText("Authorization")).not.toBeInTheDocument();
  });

  it("warns that a local address only works on this computer", () => {
    renderWithProviders(<ConnectionGuide />);
    expect(
      screen.getByText("Este endereço só funciona neste computador"),
    ).toBeInTheDocument();
  });
});
