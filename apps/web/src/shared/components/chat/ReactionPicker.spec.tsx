import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { ReactionPicker } from "./ReactionPicker";

const SIX = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

describe("ReactionPicker", () => {
  it("is one stop of Tab, on ours, read without the variation selector", async () => {
    renderWithProviders(
      <ReactionPicker
        options={SIX}
        selected="❤"
        onPick={vi.fn()}
        label="Reações"
      />,
    );
    const heart = screen.getByRole("button", { name: "❤️" });
    expect(heart).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "👍" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await userEvent.tab();
    expect(heart).toHaveFocus();
  });

  it("moves with the arrows, Home and End, and picks only on Enter or a click", async () => {
    const onPick = vi.fn();
    renderWithProviders(
      <ReactionPicker
        options={SIX}
        selected={null}
        onPick={onPick}
        label="Reações"
      />,
    );
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "👍" })).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(screen.getByRole("button", { name: "🙏" })).toHaveFocus();
    await userEvent.keyboard("{Home}{ArrowRight}");
    expect(screen.getByRole("button", { name: "❤️" })).toHaveFocus();
    await userEvent.keyboard("{End}");
    expect(screen.getByRole("button", { name: "🙏" })).toHaveFocus();
    expect(onPick).not.toHaveBeenCalled();

    await userEvent.keyboard("{Enter}");
    expect(onPick).toHaveBeenCalledWith("🙏");
    await userEvent.click(screen.getByRole("button", { name: "😮" }));
    expect(onPick).toHaveBeenLastCalledWith("😮");
  });
});
