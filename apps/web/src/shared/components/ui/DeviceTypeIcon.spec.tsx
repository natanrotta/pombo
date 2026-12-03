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
  it("names each channel", () => {
    renderWithProviders(
      <>
        {DEVICE_TYPES.map((type) => (
          <DeviceTypeIcon key={type} type={type} />
        ))}
      </>,
    );
    expect(screen.getByRole("img", { name: "WhatsApp" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Instagram" })).toBeInTheDocument();
    expect(screen.getAllByRole("img")).toHaveLength(DEVICE_TYPES.length);
  });

  it("draws every channel as its logo, in the brand's colors, never the text color", () => {
    for (const type of DEVICE_TYPES) {
      const { unmount } = renderWithProviders(<DeviceTypeIcon type={type} />);
      expect(gradientIds().length).toBeGreaterThan(0);
      expect(document.querySelector("svg")?.outerHTML).not.toContain(
        "currentColor",
      );
      unmount();
    }
  });

  it("gives every logo its own gradients, so a hidden one never blanks the others", () => {
    renderWithProviders(
      <>
        <DeviceTypeIcon type="INSTAGRAM" />
        <DeviceTypeIcon type="INSTAGRAM" />
        <DeviceTypeIcon type="WHATSAPP_OFFICIAL" />
        <DeviceTypeIcon type="WHATSAPP_OFFICIAL" />
      </>,
    );
    const ids = gradientIds();
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[\w-]+$/);
  });

  it("writes the name beside the logo when asked, out of the image role", () => {
    renderWithProviders(
      <DeviceTypeIcon type="WHATSAPP" showLabel label="WhatsApp · Vendas" />,
    );
    expect(screen.getByText("WhatsApp · Vendas")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});
