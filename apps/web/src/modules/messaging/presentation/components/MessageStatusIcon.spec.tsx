import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import { MessageStatusIcon } from "./MessageStatusIcon";

describe("MessageStatusIcon", () => {
  it.each([
    ["PENDING", "Pendente"],
    ["READ", "Lida"],
    ["FAILED", "Falhou"],
  ] as const)("%s is named %s", (status, name) => {
    renderWithProviders(<MessageStatusIcon status={status} />);
    expect(screen.getByRole("img", { name })).toBeInTheDocument();
  });

  it.each([
    ["SERVER_ACK", "Enviada"],
    ["DELIVERY_ACK", "Entregue a pelo menos uma pessoa"],
    ["READ", "Lida por pelo menos uma pessoa"],
  ] as const)("in a group, %s does not promise everybody", (status, name) => {
    renderWithProviders(<MessageStatusIcon status={status} isGroup />);
    expect(screen.getByRole("img", { name })).toBeInTheDocument();
  });
});
