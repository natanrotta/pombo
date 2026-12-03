import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppError } from "@/core/errors/AppError";
import type { AuthUser } from "@/modules/auth";
import { renderWithProviders } from "@/test/render";

const auth = vi.hoisted(() => ({ requestPasswordReset: vi.fn() }));
vi.mock("@/modules/auth/presentation/context/useAuth", () => ({
  useAuth: () => auth,
}));

const notify = vi.hoisted(() => ({ showSuccess: vi.fn(), showError: vi.fn() }));
vi.mock("@/shared/hooks/useNotify", () => ({
  useNotify: () => ({
    ...notify,
    showInfo: vi.fn(),
    showWarning: vi.fn(),
    showAutoSaved: vi.fn(),
  }),
}));

const { SecurityPanel } = await import("./SecurityPanel");

const USER: AuthUser = {
  id: "u1",
  name: "Ana Teste",
  email: "ana@teste.com",
  emailVerified: true,
  hasPassword: true,
  avatarUrl: "",
  language: "pt-BR",
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("SecurityPanel", () => {
  it("e-mails a link to the user's address and says so", async () => {
    auth.requestPasswordReset.mockResolvedValue(undefined);
    renderWithProviders(<SecurityPanel user={USER} />);

    await userEvent.click(
      screen.getByRole("button", { name: "Alterar senha" }),
    );

    await waitFor(() =>
      expect(auth.requestPasswordReset).toHaveBeenCalledWith({
        email: "ana@teste.com",
      }),
    );
    expect(notify.showSuccess).toHaveBeenCalledWith(
      "Link enviado para ana@teste.com",
    );
  });

  it("reports a refusal, such as the rate limit, and lets the user try later", async () => {
    const limited = new AppError("Too many requests", "RATE_LIMITED", 429, {
      retryAfter: 600,
    });
    auth.requestPasswordReset.mockRejectedValue(limited);
    renderWithProviders(<SecurityPanel user={USER} />);

    await userEvent.click(
      screen.getByRole("button", { name: "Alterar senha" }),
    );

    await waitFor(() =>
      expect(notify.showError).toHaveBeenCalledWith(
        limited,
        "Não foi possível enviar o link. Tente de novo em instantes.",
      ),
    );
    expect(notify.showSuccess).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Alterar senha" })).toBeEnabled();
  });

  it("tells a Google-only account it has no password, with no button", () => {
    renderWithProviders(
      <SecurityPanel user={{ ...USER, hasPassword: false }} />,
    );

    expect(screen.getByText(/Você entra com o Google/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Alterar senha" }),
    ).not.toBeInTheDocument();
  });
});
