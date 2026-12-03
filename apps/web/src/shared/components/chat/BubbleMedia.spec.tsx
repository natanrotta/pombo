import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { BubbleMedia } from "./BubbleMedia";

const motion = vi.hoisted(() => ({ isReduced: false }));

vi.mock("framer-motion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("framer-motion")>()),
  useReducedMotion: () => motion.isReduced,
}));

const GIF = { gif: true, mimeType: "image/gif" };

/** The element of a `data-cy`, which is the app's test-id attribute. */
const queryCy = (id: string) =>
  document.querySelector<HTMLElement>(`[data-cy="${id}"]`);

describe("BubbleMedia", () => {
  afterEach(() => {
    motion.isReduced = false;
  });

  it("plays an image GIF by itself", () => {
    renderWithProviders(
      <BubbleMedia kind="gif" media={GIF} src="/api/media/1" />,
    );

    expect(screen.getByRole("img", { name: "GIF" })).toHaveAttribute(
      "src",
      "/api/media/1",
    );
    expect(
      screen.queryByRole("button", { name: /Reproduzir GIF/ }),
    ).not.toBeInTheDocument();
  });

  it("holds an image GIF behind a still tile under less motion, until asked", async () => {
    motion.isReduced = true;
    renderWithProviders(
      <BubbleMedia kind="gif" media={GIF} src="/api/media/1" />,
    );

    expect(screen.queryByRole("img", { name: "GIF" })).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Reproduzir GIF: GIF" }),
    );

    expect(screen.getByRole("img", { name: "GIF" })).toHaveAttribute(
      "src",
      "/api/media/1",
    );
  });

  it("holds a video GIF on its first frame under less motion", () => {
    motion.isReduced = true;
    renderWithProviders(
      <BubbleMedia
        kind="gif"
        media={{ gif: true, mimeType: "video/mp4" }}
        src="/api/media/1"
      />,
    );

    const still = document.querySelector("video");
    expect(still?.autoplay).toBe(false);
    expect(
      screen.getByRole("button", { name: "Reproduzir GIF: GIF" }),
    ).toBeInTheDocument();
  });

  it("keeps a picture's address out of its src when it is not a file", () => {
    renderWithProviders(
      <BubbleMedia kind="image" src="javascript:alert(1)" alt="Foto" />,
    );

    // The quiet tile, not an <img> with that address.
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getByRole("img", { name: "Foto" })).toBeInTheDocument();
  });

  it("opens the picture in a dialog with a download, and gives the focus back on Esc", async () => {
    renderWithProviders(
      <BubbleMedia
        kind="image"
        media={{ mimeType: "image/jpeg", fileName: "sala.jpg" }}
        src="/api/media/7"
        alt="Olha o espaço"
      />,
    );

    const open = screen.getByRole("button", {
      name: "Ampliar imagem: Olha o espaço",
    });
    await userEvent.click(open);

    const dialog = await screen.findByRole("dialog", { name: "Imagem" });
    expect(dialog).toBeInTheDocument();
    const download = screen.getByRole("link", { name: "Baixar" });
    expect(download).toHaveAttribute("href", "/api/media/7");
    expect(download).toHaveAttribute("download", "sala.jpg");
    expect(download).toHaveAttribute("rel", "noopener noreferrer");
    expect(
      screen.getByText("Olha o espaço", { selector: "figcaption" }),
    ).toBeInTheDocument();

    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(open).toHaveFocus());
  });

  it("plays a video in the dialog, with its controls", async () => {
    renderWithProviders(
      <BubbleMedia
        kind="video"
        media={{ mimeType: "video/mp4", seconds: 42 }}
        src="/api/media/8"
      />,
    );

    expect(screen.getByText("0:42")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Reproduzir vídeo" }),
    );

    const dialog = await screen.findByRole("dialog", { name: "Vídeo" });
    const video = dialog.querySelector("video");
    expect(video?.controls).toBe(true);
    expect(video?.autoplay).toBe(true);
  });

  it("says when the channel no longer has the file, and asks for nothing", () => {
    renderWithProviders(
      <BubbleMedia kind="image" src="/api/media/1" status="unavailable" />,
    );

    expect(screen.getByText("Mídia indisponível")).toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("offers to try again a picture that did not load", async () => {
    renderWithProviders(
      <BubbleMedia kind="image" src="/api/media/1" status="stored" />,
    );

    fireEvent.error(document.querySelector("img") as HTMLImageElement);
    expect(screen.getByText("Não foi possível carregar")).toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();

    await userEvent.click(
      screen.getByRole("button", { name: "Tentar novamente" }),
    );
    expect(document.querySelector("img")).toHaveAttribute(
      "src",
      "/api/media/1",
    );
  });

  it("keeps the dialog open when the picture behind it stops loading", async () => {
    renderWithProviders(
      <BubbleMedia kind="image" src="/api/media/7" status="stored" />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Ampliar imagem" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Imagem" });

    const thumbnail = [...document.querySelectorAll("img")].find(
      (img) => !dialog.contains(img),
    );
    fireEvent.error(thumbnail as HTMLImageElement);

    expect(queryCy("bubble-media-state")).toHaveAttribute(
      "data-state",
      "failed",
    );
    expect(screen.getByRole("dialog", { name: "Imagem" })).toBe(dialog);
    expect(dialog.querySelector("img")).toHaveAttribute("src", "/api/media/7");
  });

  it("says, politely, only how a wait for the file ended", () => {
    const { rerender } = renderWithProviders(
      <BubbleMedia kind="image" src="/api/media/1" status="pending" />,
    );
    const news = () => queryCy("media-state-news");
    expect(news()).toHaveAttribute("aria-live", "polite");

    fireEvent.error(document.querySelector("img") as HTMLImageElement);
    expect(news()).toHaveTextContent("");

    rerender(<BubbleMedia kind="image" src="/api/media/1" status="stored" />);
    expect(news()).toHaveTextContent("Mídia pronta");

    // A plain failure (not after a wait) is shown, not announced.
    fireEvent.error(document.querySelector("img") as HTMLImageElement);
    expect(news()).toHaveTextContent("");
  });

  it("waits for a file Pingo is still copying, and loads it once stored", () => {
    const { rerender } = renderWithProviders(
      <BubbleMedia kind="image" src="/api/media/1" status="pending" />,
    );

    fireEvent.error(document.querySelector("img") as HTMLImageElement);
    expect(queryCy("bubble-media-state")).toHaveAttribute(
      "data-state",
      "preparing",
    );
    expect(screen.getByText("Preparando a mídia…")).toBeInTheDocument();

    rerender(<BubbleMedia kind="image" src="/api/media/1" status="stored" />);
    expect(queryCy("bubble-media-state")).toBeNull();
    expect(document.querySelector("img")).toHaveAttribute(
      "src",
      "/api/media/1",
    );
  });
});
