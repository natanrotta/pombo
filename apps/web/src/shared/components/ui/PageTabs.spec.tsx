import { useState } from "react";
import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { PageTabs } from "./PageTabs";

function DeviceTabs() {
  const [tab, setTab] = useState("overview");
  return (
    <PageTabs
      ariaLabel="Seções"
      value={tab}
      onChange={setTab}
      items={[
        { value: "overview", label: "Visão geral" },
        { value: "logs", label: "Registros", count: 24 },
        {
          value: "webhooks",
          label: "Webhooks",
          hasAlert: true,
          alertLabel: "Um webhook falhou",
        },
      ]}
    >
      <p>Painel {tab}</p>
    </PageTabs>
  );
}

describe("PageTabs", () => {
  it("is a tab list with the selected tab and its panel", () => {
    renderWithProviders(<DeviceTabs />);

    expect(screen.getByRole("tablist", { name: "Seções" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Visão geral/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByText("Painel overview")).toBeVisible();
  });

  it("shows a count and names the alert dot", () => {
    renderWithProviders(<DeviceTabs />);

    expect(screen.getByRole("tab", { name: /Registros/ })).toHaveTextContent(
      "24",
    );
    expect(
      screen.getByRole("img", { name: "Um webhook falhou" }),
    ).toBeInTheDocument();
  });

  it("switches on click", async () => {
    renderWithProviders(<DeviceTabs />);

    await userEvent.click(screen.getByRole("tab", { name: /Registros/ }));

    expect(screen.getByRole("tab", { name: /Registros/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByText("Painel logs")).toBeInTheDocument();
    expect(screen.queryByText("Painel overview")).not.toBeInTheDocument();
  });

  it("keeps only the selected tab in the tab order (the arrows move between them)", async () => {
    renderWithProviders(<DeviceTabs />);

    await userEvent.tab();

    expect(screen.getByRole("tab", { name: /Visão geral/ })).toHaveFocus();
    expect(screen.getByRole("tab", { name: /Registros/ })).toHaveAttribute(
      "tabindex",
      "-1",
    );
  });
});
