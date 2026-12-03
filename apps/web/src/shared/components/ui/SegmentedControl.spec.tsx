import { useState } from "react";
import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { SegmentedControl } from "./SegmentedControl";

function Range({ initial = "7d" as "7d" | "30d" | "90d" }) {
  const [value, setValue] = useState(initial);
  return (
    <SegmentedControl
      ariaLabel="Período"
      value={value}
      onChange={setValue}
      options={[
        { value: "7d", label: "7 dias" },
        { value: "30d", label: "30 dias", disabled: true },
        { value: "90d", label: "90 dias" },
      ]}
    />
  );
}

describe("SegmentedControl", () => {
  it("is a radio group with the current option checked and the only one in the tab order", () => {
    renderWithProviders(<Range />);

    expect(
      screen.getByRole("radiogroup", { name: "Período" }),
    ).toBeInTheDocument();
    const week = screen.getByRole("radio", { name: "7 dias" });
    expect(week).toHaveAttribute("aria-checked", "true");
    expect(week).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("radio", { name: "90 dias" })).toHaveAttribute(
      "tabindex",
      "-1",
    );
  });

  it("picks an option on click", async () => {
    renderWithProviders(<Range />);

    await userEvent.click(screen.getByRole("radio", { name: "90 dias" }));

    expect(screen.getByRole("radio", { name: "90 dias" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("moves with the arrows, skips a disabled option and wraps around", async () => {
    renderWithProviders(<Range />);
    screen.getByRole("radio", { name: "7 dias" }).focus();

    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "90 dias" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("radio", { name: "90 dias" })).toHaveFocus();

    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "7 dias" })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    await userEvent.keyboard("{End}");
    expect(screen.getByRole("radio", { name: "90 dias" })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    await userEvent.keyboard("{Home}");
    expect(screen.getByRole("radio", { name: "7 dias" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("lays out tiles in a grid that keeps the same radio semantics", async () => {
    const options = ["a", "b", "c", "d"].map((value) => ({
      value,
      label: value.toUpperCase(),
      icon: <span>•</span>,
    }));
    function Tiles() {
      const [value, setValue] = useState("a");
      return (
        <SegmentedControl
          variant="grid"
          ariaLabel="Tipo"
          value={value}
          onChange={setValue}
          options={options}
        />
      );
    }
    renderWithProviders(<Tiles />);

    const group = screen.getByRole("radiogroup", { name: "Tipo" });
    expect(group).toHaveAttribute("data-variant", "grid");
    screen.getByRole("radio", { name: "A" }).focus();
    await userEvent.keyboard("{End}");
    expect(screen.getByRole("radio", { name: "D" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });
});
