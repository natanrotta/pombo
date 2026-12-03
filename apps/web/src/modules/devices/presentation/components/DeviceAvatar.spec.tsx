import { describe, expect, it } from "vitest";
import { makeWhatsAppDevice } from "@/test/factories";
import { renderWithProviders } from "@/test/render";
import { apiUrl } from "@/core/http/apiUrl";
import { DeviceAvatar } from "./DeviceAvatar";

const avatar = () =>
  document.querySelector<HTMLElement>("[data-cy='device-avatar']")!;

describe("DeviceAvatar", () => {
  it("shows the device's initials while it has no photo", () => {
    renderWithProviders(
      <DeviceAvatar device={makeWhatsAppDevice({ name: "Vendas Norte" })} />,
    );
    expect(avatar()).toHaveTextContent("VN");
    expect(avatar().querySelector("img")?.getAttribute("src") ?? null).toBe(
      null,
    );
  });

  it("loads the device's own photo from the API", () => {
    renderWithProviders(
      <DeviceAvatar
        device={makeWhatsAppDevice({ avatarUrl: "/devices/d1/avatar?v=3" })}
      />,
    );
    expect(avatar().querySelector("img")).toHaveAttribute(
      "src",
      apiUrl("/devices/d1/avatar?v=3"),
    );
  });

  it("dots its state", () => {
    renderWithProviders(
      <DeviceAvatar device={makeWhatsAppDevice({ status: "CONNECTED" })} />,
    );
    expect(avatar().querySelector("[data-phase]")).toHaveAttribute(
      "data-phase",
      "online",
    );
  });
});
