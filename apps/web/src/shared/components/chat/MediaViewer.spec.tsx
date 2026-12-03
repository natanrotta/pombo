import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { MediaViewer } from "./MediaViewer";

const motion = vi.hoisted(() => ({ isReduced: false }));

vi.mock("framer-motion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("framer-motion")>()),
  useReducedMotion: () => motion.isReduced,
}));

const base = {
  isOpen: true,
  onClose: () => undefined,
  title: "GIF",
};

describe("MediaViewer", () => {
  afterEach(() => {
    motion.isReduced = false;
  });

  it("opens nothing for an address that is not a file", () => {
    renderWithProviders(
      <MediaViewer
        {...base}
        kind="image"
        src="javascript:alert(1)"
        isVideo={false}
      />,
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.querySelector("a[href^='javascript']")).toBeNull();
  });

  it("loops a GIF without sound, by itself", async () => {
    renderWithProviders(
      <MediaViewer {...base} kind="gif" src="/api/media/1" isVideo />,
    );

    const video = (await screen.findByRole("dialog")).querySelector("video");
    expect(video?.loop).toBe(true);
    expect(video?.muted).toBe(true);
    expect(video?.autoplay).toBe(true);
    expect(video?.controls).toBe(false);
  });

  it("lets a GIF wait with its controls under less motion", async () => {
    motion.isReduced = true;
    renderWithProviders(
      <MediaViewer {...base} kind="gif" src="/api/media/1" isVideo />,
    );

    const video = (await screen.findByRole("dialog")).querySelector("video");
    expect(video?.autoplay).toBe(false);
    expect(video?.controls).toBe(true);
  });

  it("says when the picture did not load, and tries again", async () => {
    renderWithProviders(
      <MediaViewer {...base} kind="image" src="/api/media/2" isVideo={false} />,
    );

    const dialog = await screen.findByRole("dialog");
    fireEvent.error(dialog.querySelector("img") as HTMLImageElement);
    expect(screen.getByText("Não foi possível carregar")).toBeInTheDocument();
    expect(dialog.querySelector("img")).toBeNull();

    await userEvent.click(
      screen.getByRole("button", { name: "Tentar novamente" }),
    );
    expect(dialog.querySelector("img")).toHaveAttribute("src", "/api/media/2");
  });

  it("tries a file that did not load again when it is opened again", async () => {
    const viewer = (isOpen: boolean) => (
      <MediaViewer
        {...base}
        isOpen={isOpen}
        kind="image"
        src="/api/media/3"
        isVideo={false}
      />
    );
    const { rerender } = renderWithProviders(viewer(true));
    const dialog = await screen.findByRole("dialog");
    fireEvent.error(dialog.querySelector("img") as HTMLImageElement);
    expect(screen.getByText("Não foi possível carregar")).toBeInTheDocument();

    rerender(viewer(false));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    rerender(viewer(true));

    const again = await screen.findByRole("dialog");
    expect(again.querySelector("img")).toHaveAttribute("src", "/api/media/3");
    expect(
      screen.queryByText("Não foi possível carregar"),
    ).not.toBeInTheDocument();
  });

  it("mounts nothing while closed", () => {
    renderWithProviders(
      <MediaViewer
        {...base}
        isOpen={false}
        kind="video"
        src="/api/media/1"
        isVideo
      />,
    );

    expect(document.querySelector("video")).toBeNull();
  });
});
