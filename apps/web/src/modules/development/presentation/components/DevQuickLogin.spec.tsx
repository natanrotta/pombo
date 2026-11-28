import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { httpClient } from "@/core/http/httpClient";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import { STORAGE_KEYS } from "@/shared/constants/storageKeys";
import authPtBR from "@/shared/i18n/locales/pt-BR/auth.json";
import { renderWithProviders } from "@/test/render";
import { DevQuickLogin } from "./DevQuickLogin";

const showErrorMock = vi.fn();
vi.mock("@/shared/hooks/useNotify", () => ({
  useNotify: () => ({ showError: showErrorMock }),
}));

const text = authPtBR.signIn.devLogin;
const demoUser = {
  id: "user-1",
  name: "Demo User",
  email: "demo@example.com",
  accountId: "account-1",
  accountName: "Demo Account",
  avatarUrl: null,
};

async function openPanel() {
  const user = userEvent.setup();
  renderWithProviders(<DevQuickLogin />);
  await user.click(screen.getByRole("button", { name: new RegExp(text.title) }));
  return user;
}

describe("DevQuickLogin", () => {
  const assign = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("location", { ...window.location, assign });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("asks for the users only after the drawer opens", async () => {
    const get = vi.spyOn(httpClient, "get").mockResolvedValue([demoUser]);
    renderWithProviders(<DevQuickLogin />);
    expect(get).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: new RegExp(text.title) }));

    expect(await screen.findByText(/demo@example\.com/)).toBeInTheDocument();
  });

  it("signs in with one click, drops a half-way sign-up and reloads into the app", async () => {
    vi.spyOn(httpClient, "get").mockResolvedValue([demoUser]);
    const post = vi.spyOn(httpClient, "post").mockResolvedValue({});
    sessionStorage.setItem(STORAGE_KEYS.emailVerifyToken, "scoped-token");
    const user = await openPanel();

    await user.click(await screen.findByRole("button", { name: /demo@example\.com/ }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith(ROUTE_PATHS.devices));
    expect(post).toHaveBeenCalledWith(
      "/dev/impersonate",
      { userId: "user-1" },
      { skipSessionExpiredRedirect: true },
    );
    expect(sessionStorage.getItem(STORAGE_KEYS.emailVerifyToken)).toBeNull();
  });

  it("stays on the page and reports a failed sign-in", async () => {
    vi.spyOn(httpClient, "get").mockResolvedValue([demoUser]);
    vi.spyOn(httpClient, "post").mockRejectedValue(new Error("boom"));
    const user = await openPanel();

    await user.click(await screen.findByRole("button", { name: /demo@example\.com/ }));

    await waitFor(() =>
      expect(showErrorMock).toHaveBeenCalledWith(undefined, text.signInError),
    );
    expect(assign).not.toHaveBeenCalled();
  });

  it("explains what to check when the list cannot load, and retries", async () => {
    const get = vi
      .spyOn(httpClient, "get")
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce([]);
    const user = await openPanel();
    expect(await screen.findByText(text.loadError)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: text.retry }));

    expect(await screen.findByText(text.empty)).toBeInTheDocument();
    expect(get).toHaveBeenCalledTimes(2);
  });
});
