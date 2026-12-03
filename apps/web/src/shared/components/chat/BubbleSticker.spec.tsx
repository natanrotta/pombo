import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { BubbleSticker } from "./BubbleSticker";

const motion = vi.hoisted(() => ({ isReduced: false }));

vi.mock("framer-motion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("framer-motion")>()),
  useReducedMotion: () => motion.isReduced,
}));

const MOVING = { mimeType: "image/webp", animated: true };

describe("BubbleSticker", () => {
  afterEach(() => {
    motion.isReduced = false;
  });

  it("shows a moving sticker by itself", () => {
    renderWithProviders(<BubbleSticker media={MOVING} src="/api/media/1" />);

    expect(screen.getByRole("img", { name: "Figurinha" })).toHaveAttribute(
      "src",
      "/api/media/1",
    );
  });

  it("holds a moving sticker behind a still tile under less motion, until asked", async () => {
    motion.isReduced = true;
    renderWithProviders(<BubbleSticker media={MOVING} src="/api/media/1" />);

    expect(document.querySelector("img")).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Reproduzir figurinha" }),
    );
    expect(screen.getByRole("img", { name: "Figurinha" })).toHaveAttribute(
      "src",
      "/api/media/1",
    );
  });

  it("keeps a still sticker as it is under less motion", () => {
    motion.isReduced = true;
    renderWithProviders(
      <BubbleSticker media={{ mimeType: "image/webp" }} src="/api/media/1" />,
    );

    expect(screen.getByRole("img", { name: "Figurinha" })).toBeInTheDocument();
  });

  it("keeps its square with a quiet tile without the file", () => {
    renderWithProviders(<BubbleSticker media={MOVING} />);

    expect(screen.getByRole("img", { name: "Figurinha" }).tagName).not.toBe(
      "IMG",
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
