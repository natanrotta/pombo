import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import { CountBadge } from "./CountBadge";

describe("CountBadge", () => {
  it("draws nothing for zero or less", () => {
    renderWithProviders(
      <>
        <CountBadge count={0} />
        <CountBadge count={-2} />
      </>,
    );

    expect(screen.queryByText("0")).not.toBeInTheDocument();
    expect(screen.queryByText("-2")).not.toBeInTheDocument();
  });

  it("shows the number, and caps it", () => {
    renderWithProviders(
      <>
        <CountBadge count={7} />
        <CountBadge count={128} />
        <CountBadge count={12} max={9} />
      </>,
    );

    expect(screen.getByText("7")).toBeInTheDocument();
    expect(screen.getByText("99+")).toBeInTheDocument();
    expect(screen.getByText("9+")).toBeInTheDocument();
  });

  it("takes an accessible text", () => {
    renderWithProviders(<CountBadge count={3} ariaLabel="3 não lidas" />);

    expect(screen.getByLabelText("3 não lidas")).toBeInTheDocument();
  });
});
