import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import { MessageText } from "@/modules/conversations/presentation/components/MessageText";

describe("MessageText", () => {
  it("reads WhatsApp's marks", () => {
    renderWithProviders(<MessageText text="oi *você*" />);
    expect(screen.getByText("você").tagName).toBe("STRONG");
  });

  it("plain keeps the marks as characters", () => {
    renderWithProviders(<MessageText text="oi *você*" plain />);
    expect(screen.getByText("oi *você*")).toBeInTheDocument();
    expect(document.querySelector("strong")).toBeNull();
  });
});
