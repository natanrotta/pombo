import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import { StatusBadge } from "./StatusBadge";

/** Every rule the page's style sheets hold, as text. */
function css(): string {
  return [...document.querySelectorAll("style")]
    .map((style) => style.textContent ?? "")
    .join("\n");
}

describe("StatusBadge", () => {
  it("rests the live ring as a still, visible halo under less motion", () => {
    renderWithProviders(
      <StatusBadge status="success" label="Conectado" isLive />,
    );
    expect(screen.getByText("Conectado")).toBeInTheDocument();

    const reduced = [
      ...css().matchAll(
        /@media \(prefers-reduced-motion: ?reduce\)\{([^@]*?)\}\}/g,
      ),
    ].map((match) => match[1]);
    // The app-wide switch (`*, *::before, *::after`) comes first; the ring's
    // own block is the badge's `::after`.
    const ring = reduced.find(
      (block) => !block.startsWith("*,") && block.includes("::after"),
    );
    expect(ring).toBeDefined();
    expect(ring).toContain("animation:none");
    expect(ring).toMatch(/opacity:0?\.25/);
    expect(ring).toContain("scale(2.2)");
  });
});
