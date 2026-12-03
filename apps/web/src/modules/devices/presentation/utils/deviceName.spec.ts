import { describe, expect, it } from "vitest";
import { canSaveDeviceName, DEVICE_NAME_MAX } from "./deviceName";

describe("canSaveDeviceName", () => {
  it("is false while the name is the saved one", () => {
    expect(canSaveDeviceName("Vendas", "Vendas")).toBe(false);
    expect(canSaveDeviceName("  Vendas  ", "Vendas")).toBe(false);
  });

  it("is false for an empty name", () => {
    expect(canSaveDeviceName("", "Vendas")).toBe(false);
    expect(canSaveDeviceName("   ", "Vendas")).toBe(false);
  });

  it("is false past the limit, and true at it", () => {
    expect(canSaveDeviceName("a".repeat(DEVICE_NAME_MAX + 1), "Vendas")).toBe(
      false,
    );
    expect(canSaveDeviceName("a".repeat(DEVICE_NAME_MAX), "Vendas")).toBe(true);
  });

  it("is true for a new name, measured without the spaces around it", () => {
    expect(canSaveDeviceName(" Suporte ", "Vendas")).toBe(true);
    expect(
      canSaveDeviceName(` ${"a".repeat(DEVICE_NAME_MAX)} `, "Vendas"),
    ).toBe(true);
  });
});
