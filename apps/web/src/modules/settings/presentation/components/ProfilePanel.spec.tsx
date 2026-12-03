import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MAX_IMAGE_UPLOAD_BYTES } from "@pingo/shared-types";
import type { AuthUser } from "@/modules/auth";
import { renderWithProviders } from "@/test/render";

const auth = vi.hoisted(() => ({
  updateProfile: vi.fn(),
  uploadAvatar: vi.fn(),
  removeAvatar: vi.fn(),
}));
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

const { ProfilePanel } = await import("./ProfilePanel");

const USER: AuthUser = {
  id: "u1",
  name: "Ana Teste",
  email: "ana@teste.com",
  emailVerified: true,
  hasPassword: true,
  avatarUrl: "",
  language: "pt-BR",
};

const png = (size = 1024) =>
  new File([new Uint8Array(size)], "me.png", { type: "image/png" });

beforeEach(() => {
  vi.clearAllMocks();
  auth.updateProfile.mockResolvedValue(undefined);
  auth.uploadAvatar.mockResolvedValue(undefined);
  auth.removeAvatar.mockResolvedValue(undefined);
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
});

describe("ProfilePanel", () => {
  it("shows the e-mail read-only, with a copy button", () => {
    renderWithProviders(<ProfilePanel user={USER} />);

    expect(screen.getAllByText("ana@teste.com").length).toBeGreaterThan(0);
    expect(
      screen.getByRole("button", { name: "Copiar e-mail" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("textbox", { name: "E-mail" }),
    ).not.toBeInTheDocument();
  });

  it("saves a changed name with Salvar, which is off while nothing changed", async () => {
    renderWithProviders(<ProfilePanel user={USER} />);
    const save = screen.getByRole("button", { name: "Salvar" });
    expect(save).toBeDisabled();

    const name = screen.getByRole("textbox", { name: "Nome completo" });
    await userEvent.clear(name);
    await userEvent.type(name, "  Ana Souza ");
    await userEvent.click(save);

    await waitFor(() =>
      expect(auth.updateProfile).toHaveBeenCalledWith({ name: "Ana Souza" }),
    );
    expect(notify.showSuccess).toHaveBeenCalledWith("Nome salvo");
  });

  it("does not save an empty name and says why", async () => {
    renderWithProviders(<ProfilePanel user={USER} />);

    await userEvent.clear(
      screen.getByRole("textbox", { name: "Nome completo" }),
    );

    expect(screen.getByText("Informe seu nome.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
  });

  it("uploads a photo picked from the camera when there is none", async () => {
    renderWithProviders(<ProfilePanel user={USER} />);
    const input = document.querySelector<HTMLInputElement>(
      '[data-cy="profile-photo-input"]',
    )!;
    const click = vi.spyOn(input, "click");

    await userEvent.click(screen.getByRole("button", { name: "Trocar foto" }));
    expect(click).toHaveBeenCalled();
    await userEvent.upload(input, png());

    await waitFor(() => expect(auth.uploadAvatar).toHaveBeenCalledTimes(1));
    expect(notify.showSuccess).toHaveBeenCalledWith("Foto atualizada");
  });

  it("refuses a photo over the limit without sending it", async () => {
    renderWithProviders(<ProfilePanel user={USER} />);
    const input = document.querySelector<HTMLInputElement>(
      '[data-cy="profile-photo-input"]',
    )!;

    await userEvent.upload(input, png(MAX_IMAGE_UPLOAD_BYTES + 1));

    expect(auth.uploadAvatar).not.toHaveBeenCalled();
    expect(notify.showError).toHaveBeenCalledWith(
      undefined,
      "A foto passa do limite de 5 MB.",
    );
  });

  it("removes the photo from the camera's menu", async () => {
    renderWithProviders(
      <ProfilePanel user={{ ...USER, avatarUrl: "https://cdn/me.png" }} />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Foto de perfil" }),
    );
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Remover foto" }),
    );

    await waitFor(() => expect(auth.removeAvatar).toHaveBeenCalledTimes(1));
    expect(notify.showSuccess).toHaveBeenCalledWith("Foto removida");
  });

  it("keeps focus on the camera through a removal", async () => {
    // The menu moves focus a frame after it opens and after it closes. Only
    // the frames run on a fake clock, flushed by hand after each step, so the
    // focus is checked at once instead of waited for on the wall clock, which
    // a loaded run can outlast.
    vi.useFakeTimers({
      toFake: ["requestAnimationFrame", "cancelAnimationFrame"],
    });
    const frames = () => act(() => vi.advanceTimersByTimeAsync(100));
    try {
      const withPhoto = { ...USER, avatarUrl: "https://cdn/me.png" };
      const { rerender } = renderWithProviders(
        <ProfilePanel user={withPhoto} />,
      );
      const camera = screen.getByRole("button", { name: "Foto de perfil" });

      await userEvent.click(camera);
      await frames();
      await userEvent.click(
        screen.getByRole("menuitem", { name: "Remover foto" }),
      );
      await frames();
      await waitFor(() => expect(auth.removeAvatar).toHaveBeenCalledTimes(1));
      // The session drops the photo: the same button now opens the file picker.
      rerender(<ProfilePanel user={USER} />);
      await frames();

      const after = screen.getByRole("button", { name: "Trocar foto" });
      expect(after).toBe(camera);
      expect(after).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the camera in place while a photo uploads", async () => {
    let finish: () => void = () => {};
    auth.uploadAvatar.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    renderWithProviders(<ProfilePanel user={USER} />);
    const camera = screen.getByRole("button", { name: "Trocar foto" });
    const input = document.querySelector<HTMLInputElement>(
      '[data-cy="profile-photo-input"]',
    )!;

    await userEvent.upload(input, png());
    await waitFor(() => expect(camera).toHaveAttribute("aria-busy", "true"));
    // Same node, never `disabled` (which would drop focus), so a keyboard
    // user stays where they were.
    expect(camera).toBeInTheDocument();
    expect(camera).not.toBeDisabled();
    expect(camera).toHaveAttribute("aria-disabled", "true");

    finish();
    await waitFor(() => expect(camera).toHaveAttribute("aria-busy", "false"));
    expect(screen.getByRole("button", { name: "Trocar foto" })).toBe(camera);
  });

  it("shows the initials when there is no photo", () => {
    renderWithProviders(<ProfilePanel user={USER} />);

    expect(screen.getByText("AT")).toBeInTheDocument();
  });
});
