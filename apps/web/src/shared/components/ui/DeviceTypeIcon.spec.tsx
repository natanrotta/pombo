import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { DEVICE_TYPES } from "@pingo/shared-types";
import { renderWithProviders } from "@/test/render";
import { DeviceTypeIcon } from "./DeviceTypeIcon";

const gradientIds = () =>
  [...document.querySelectorAll("linearGradient, radialGradient")].map(
    (node) => node.id,
  );

describe("DeviceTypeIcon", () => {
  it("names each channel, in both looks", () => {
    for (const variant of ["mark", "tile"] as const) {
      const { unmount } = renderWithProviders(
        <>
          {DEVICE_TYPES.map((type) => (
            <DeviceTypeIcon key={type} type={type} variant={variant} />
          ))}
        </>,
      );
      expect(screen.getByRole("img", { name: "WhatsApp" })).toBeInTheDocument();
      expect(
        screen.getByRole("img", { name: "Instagram" }),
      ).toBeInTheDocument();
      expect(screen.getAllByRole("img")).toHaveLength(DEVICE_TYPES.length);
      unmount();
    }
  });

  it("draws the one-color mark with the text color, the tile with the brand's", () => {
    const { unmount } = renderWithProviders(<DeviceTypeIcon type="WHATSAPP" />);
    expect(document.querySelector("svg")).toHaveAttribute(
      "fill",
      "currentColor",
    );
    expect(gradientIds()).toHaveLength(0);
    unmount();
    renderWithProviders(<DeviceTypeIcon type="WHATSAPP" variant="tile" />);
    expect(gradientIds().length).toBeGreaterThan(0);
  });

  it("gives every tile its own gradients, so a hidden one never blanks the others", () => {
    renderWithProviders(
      <>
        <DeviceTypeIcon type="INSTAGRAM" variant="tile" />
        <DeviceTypeIcon type="INSTAGRAM" variant="tile" />
        <DeviceTypeIcon type="WHATSAPP_OFFICIAL" variant="tile" />
        <DeviceTypeIcon type="WHATSAPP_OFFICIAL" variant="tile" />
      </>,
    );
    const ids = gradientIds();
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[\w-]+$/);
  });

  it("writes the name beside the mark when asked, out of the image role", () => {
    renderWithProviders(
      <DeviceTypeIcon type="WHATSAPP" showLabel label="WhatsApp · Vendas" />,
    );
    expect(screen.getByText("WhatsApp · Vendas")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});
