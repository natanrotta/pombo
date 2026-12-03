import { describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import { BUBBLE_SAMPLES } from "../components/styleguide/bubbleSamples";

// The language switch saves the choice on the signed-in user.
vi.mock("@/modules/auth/presentation/context/useAuth", () => ({
  useAuth: () => ({ user: null, updateProfile: vi.fn() }),
}));

const { StyleguidePage } = await import("./StyleguidePage");

function section(id: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(
    `[data-cy="styleguide-${id}"]`,
  );
  if (!element) throw new Error(`No styleguide section "${id}"`);
  return element;
}

describe("StyleguidePage", () => {
  it("renders every section", () => {
    renderWithProviders(<StyleguidePage />);

    for (const id of [
      "mascot",
      "typography",
      "colors",
      "shadows",
      "buttons",
      "badges",
      "fields",
      "cards",
      "states",
      "controls",
      "components",
      "overlays",
      "bubbles",
    ]) {
      expect(section(id)).toBeInTheDocument();
    }
  });

  it("lists the chat tokens with the others", () => {
    renderWithProviders(<StyleguidePage />);

    expect(within(section("colors")).getByText("chat.out")).toBeInTheDocument();
    expect(
      within(section("colors")).getByText("status.warning.fg"),
    ).toBeInTheDocument();
  });

  it("draws every bubble specimen in both themes", () => {
    renderWithProviders(<StyleguidePage />);

    for (const appearance of ["light", "dark"]) {
      const wall = document.querySelector<HTMLElement>(
        `[data-cy="bubble-wall-${appearance}"]`,
      );
      expect(wall).not.toBeNull();
      const drawn = [...wall!.querySelectorAll("[data-sample]")].map((node) =>
        node.getAttribute("data-sample"),
      );
      expect(drawn).toEqual(BUBBLE_SAMPLES.map((sample) => sample.id));
    }
    expect(screen.getAllByText("GIF").length).toBeGreaterThan(0);
  });

  it("draws the actions of a message (an Instagram comment's too), the picker and the reply chip in both themes", () => {
    renderWithProviders(<StyleguidePage />);

    for (const appearance of ["light", "dark"]) {
      const wall = document.querySelector<HTMLElement>(
        `[data-cy="actions-wall-${appearance}"]`,
      );
      expect(wall).not.toBeNull();
      // Theirs, ours, and an Instagram comment's (with its own menu items).
      expect(
        within(wall!).getAllByRole("toolbar", { name: "Ações da mensagem" }),
      ).toHaveLength(3);
      expect(
        within(wall!).getByRole("toolbar", { name: "Reações" }),
      ).toBeInTheDocument();
      expect(
        within(wall!).getAllByRole("button", { name: "Cancelar resposta" }),
      ).toHaveLength(2);
    }
  });
});
