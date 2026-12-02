import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import { MessageReactions } from "@/modules/conversations/presentation/components/MessageReactions";
import { groupReactions } from "@/modules/conversations/presentation/utils/groupReactions";

const at = "2026-01-01T12:00:00Z";
const reactions = [
  { emoji: "👍", fromMe: false, senderName: "Ana", reactedAt: at },
  { emoji: "❤️", fromMe: false, senderName: null, reactedAt: at },
  { emoji: "👍", fromMe: true, senderName: null, reactedAt: at },
];

describe("MessageReactions", () => {
  it("groups by emoji, in the order they came, with who reacted", () => {
    expect(groupReactions(reactions, "Você", "Alguém")).toEqual([
      { emoji: "👍", names: ["Ana", "Você"], hasMine: true },
      { emoji: "❤️", names: ["Alguém"], hasMine: false },
    ]);
  });

  it("shows one chip per emoji, a count when more than one, and marks ours", () => {
    renderWithProviders(<MessageReactions reactions={reactions} />);
    const chips = screen.getAllByRole("listitem");
    expect(chips).toHaveLength(2);
    expect(chips[0]).toHaveTextContent("👍2");
    expect(chips[0]).toHaveAttribute("data-mine", "true");
    expect(chips[0]!.getAttribute("aria-label")).toContain("Ana");
    expect(chips[1]).toHaveTextContent("❤️");
    expect(chips[1]).not.toHaveAttribute("data-mine");
  });

  it("shows nothing without reactions", () => {
    const { container } = renderWithProviders(
      <MessageReactions reactions={[]} />,
    );
    expect(container.querySelector("ul")).toBeNull();
  });
});
