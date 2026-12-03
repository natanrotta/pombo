import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { COMMON_EMOJIS, EmojiPicker } from "./EmojiPicker";

describe("EmojiPicker", () => {
  it("opens a grid of emojis on the first one, and picks one with a click", async () => {
    const onSelect = vi.fn();
    renderWithProviders(<EmojiPicker label="Emoji" onSelect={onSelect} />);
    await userEvent.click(screen.getByRole("button", { name: "Emoji" }));
    const grid = await screen.findByRole("group", { name: "Emoji" });
    expect(grid.querySelectorAll("button")).toHaveLength(COMMON_EMOJIS.length);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: COMMON_EMOJIS[0] }),
      ).toHaveFocus(),
    );

    await userEvent.click(screen.getByRole("button", { name: "👍" }));
    expect(onSelect).toHaveBeenCalledWith("👍");
    await waitFor(() =>
      expect(
        screen.queryByRole("group", { name: "Emoji" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("moves through the grid with the arrows, Home and End, and picks with Enter", async () => {
    const onSelect = vi.fn();
    renderWithProviders(<EmojiPicker label="Emoji" onSelect={onSelect} />);
    await userEvent.click(screen.getByRole("button", { name: "Emoji" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: COMMON_EMOJIS[0] }),
      ).toHaveFocus(),
    );

    await userEvent.keyboard("{ArrowRight}{ArrowDown}");
    expect(
      screen.getByRole("button", { name: COMMON_EMOJIS[9] }),
    ).toHaveFocus();
    await userEvent.keyboard("{End}");
    expect(
      screen.getByRole("button", {
        name: COMMON_EMOJIS[COMMON_EMOJIS.length - 1],
      }),
    ).toHaveFocus();
    await userEvent.keyboard("{Home}{Enter}");
    expect(onSelect).toHaveBeenCalledWith(COMMON_EMOJIS[0]);
  });

  it("does not open while disabled", () => {
    renderWithProviders(
      <EmojiPicker label="Emoji" onSelect={() => undefined} isDisabled />,
    );
    expect(screen.getByRole("button", { name: "Emoji" })).toBeDisabled();
  });
});
