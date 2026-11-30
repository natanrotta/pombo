import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import type { ReviewMessage } from "@/modules/messaging/domain/entities/Message";

const repositories = vi.hoisted(() => ({
  devices: { list: vi.fn() },
  messaging: { listForReview: vi.fn(), review: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({ repositories }));

const { ApprovalsPage } = await import("./ApprovalsPage");

const { devices, messaging } = repositories;

const review = (overrides: Partial<ReviewMessage>): ReviewMessage => ({
  id: "o1",
  deviceId: "d1",
  recipient: { jid: "1@lid", phone: "5511999990000", name: "Banco Oficial" },
  type: "text",
  source: "mcp",
  status: "HELD",
  failureReason: null,
  isFirstContact: true,
  text: "Olá!",
  createdAt: "2026-01-01T12:00:00Z",
  expiresAt: "2026-01-02T12:00:00Z",
  ...overrides,
});
const click = async (name: string) =>
  userEvent.click(await screen.findByRole("button", { name }));

beforeEach(() => {
  vi.resetAllMocks();
  devices.list.mockResolvedValue([{ id: "d1", name: "Atendimento" }]);
  messaging.review.mockResolvedValue({});
});

describe("ApprovalsPage", () => {
  it("shows the real number next to the name, the text and the origin", async () => {
    messaging.listForReview.mockResolvedValue([review({})]);
    renderWithProviders(<ApprovalsPage />);

    expect(
      await screen.findByText("Banco Oficial · +55 (11) 99999-0000"),
    ).toBeInTheDocument();
    expect(screen.getByText("Olá!")).toBeInTheDocument();
    expect(screen.getByText("Primeiro contato")).toBeInTheDocument();
    expect(
      await screen.findByText(/Atendimento · por um agente \(MCP\)/),
    ).toBeInTheDocument();
  });

  it.each([
    ["Aprovar", "approve"],
    ["Recusar", "reject"],
  ])("%s decides and updates the list", async (label, action) => {
    messaging.listForReview
      .mockResolvedValueOnce([review({})])
      .mockResolvedValue([]);
    renderWithProviders(<ApprovalsPage />);
    await click(label);
    expect(messaging.review).toHaveBeenCalledWith("o1", action);
    expect(await screen.findByText("Tudo em dia")).toBeInTheDocument();
  });

  it("a failed message is sent again directly", async () => {
    messaging.listForReview.mockResolvedValue([review({ status: "FAILED" })]);
    renderWithProviders(<ApprovalsPage />);
    await click("Enviar de novo");
    await waitFor(() =>
      expect(messaging.review).toHaveBeenCalledWith("o1", "resend"),
    );
  });

  it("an uncertain one asks first, because it may be duplicated", async () => {
    messaging.listForReview.mockResolvedValue([
      review({ status: "UNCERTAIN" }),
    ]);
    renderWithProviders(<ApprovalsPage />);
    await click("Enviar de novo");
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("pode duplicar a mensagem");
    expect(messaging.review).not.toHaveBeenCalled();

    await userEvent.click(
      dialog.querySelector('[data-cy="confirm-dialog-confirm"]')!,
    );
    await waitFor(() =>
      expect(messaging.review).toHaveBeenCalledWith("o1", "resend"),
    );
  });

  it("does not say all is well when the list failed to load", async () => {
    messaging.listForReview.mockRejectedValue(new Error("down"));
    renderWithProviders(<ApprovalsPage />);
    expect(
      await screen.findByText("Não foi possível carregar"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Tudo em dia")).not.toBeInTheDocument();
  });
});
