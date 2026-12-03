import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { BubbleMedia } from "./BubbleMedia";

const motion = vi.hoisted(() => ({ isReduced: false }));

vi.mock("framer-motion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("framer-motion")>()),
  useReducedMotion: () => motion.isReduced,
}));

const GIF = { gif: true, mimeType: "image/gif" };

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

  it("keeps a picture's address out of its src when it is not a file", () => {
    renderWithProviders(
      <BubbleMedia kind="image" src="javascript:alert(1)" alt="Foto" />,
    );

    // The quiet tile, not an <img> with that address.
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getByRole("img", { name: "Foto" })).toBeInTheDocument();
  });
});
