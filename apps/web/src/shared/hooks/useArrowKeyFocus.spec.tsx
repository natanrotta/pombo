import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useArrowKeyFocus } from "./useArrowKeyFocus";

function Bar({ orientation }: { orientation: "vertical" | "horizontal" }) {
  const handleKeyDown = useArrowKeyFocus(orientation);
  return (
    <nav onKeyDown={handleKeyDown}>
      <a href="#a">A</a>
      <a href="#b">B</a>
      <a href="#c">C</a>
    </nav>
  );
}

const link = (name: string) => screen.getByRole("link", { name });

describe("useArrowKeyFocus", () => {
  it("steps and wraps with the horizontal arrows", () => {
    render(<Bar orientation="horizontal" />);
    link("C").focus();

    fireEvent.keyDown(link("C"), { key: "ArrowRight" });
    expect(link("A")).toHaveFocus();
    fireEvent.keyDown(link("A"), { key: "ArrowLeft" });
    expect(link("C")).toHaveFocus();
    fireEvent.keyDown(link("C"), { key: "ArrowLeft" });
    expect(link("B")).toHaveFocus();
  });

  it("ignores the arrows of the other orientation", () => {
    render(<Bar orientation="horizontal" />);
    link("A").focus();

    const event = fireEvent.keyDown(link("A"), { key: "ArrowDown" });
    expect(event).toBe(true);
    expect(link("A")).toHaveFocus();
  });

  it.each(["altKey", "ctrlKey", "metaKey", "shiftKey"])(
    "leaves an arrow held with %s to the browser",
    (modifier) => {
      render(<Bar orientation="horizontal" />);
      link("B").focus();

      // fireEvent returns false when the handler called preventDefault.
      const notPrevented = fireEvent.keyDown(link("B"), {
        key: "ArrowLeft",
        [modifier]: true,
      });
      expect(notPrevented).toBe(true);
      expect(link("B")).toHaveFocus();
    },
  );
});
