import { useState } from "react";
import { expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { DeviceTypeIcon } from "./DeviceTypeIcon";
import { InlineSelect } from "./InlineSelect";

it("as a menu, it shows the icons and which option is the current one", async () => {
  const onChange = vi.fn();
  renderWithProviders(
    <InlineSelect
      variant="menu"
      ariaLabel="Dispositivo"
      value="all"
      onChange={onChange}
      options={[
        { value: "all", label: "Todos" },
        {
          value: "o1",
          label: "Loja",
          icon: <DeviceTypeIcon type="WHATSAPP_OFFICIAL" />,
        },
      ]}
    />,
  );
  await userEvent.click(
    screen.getByRole("button", { name: "Dispositivo: Todos" }),
  );
  expect(
    await screen.findByRole("menuitemradio", { name: "Todos" }),
  ).toBeChecked();
  await userEvent.click(
    screen.getByRole("menuitemradio", { name: "API oficial Loja" }),
  );
  expect(onChange).toHaveBeenCalledWith("o1");
});

it("as a menu, it can go back to an option with an empty value", async () => {
  const onChange = vi.fn();
  function Filter() {
    const [value, setValue] = useState("");
    return (
      <InlineSelect
        variant="menu"
        ariaLabel="Dispositivo"
        value={value}
        onChange={(next) => {
          onChange(next);
          setValue(next);
        }}
        options={[
          { value: "", label: "Todos" },
          { value: "o1", label: "Loja" },
        ]}
      />
    );
  }
  renderWithProviders(<Filter />);
  const choose = async (current: string, next: string) => {
    await userEvent.click(
      screen.getByRole("button", { name: `Dispositivo: ${current}` }),
    );
    expect(
      await screen.findByRole("menuitemradio", { name: current }),
    ).toBeChecked();
    await userEvent.click(screen.getByRole("menuitemradio", { name: next }));
  };

  await choose("Todos", "Loja");
  await choose("Loja", "Todos");
  expect(onChange.mock.calls).toEqual([["o1"], [""]]);
  expect(
    screen.getByRole("button", { name: "Dispositivo: Todos" }),
  ).toBeInTheDocument();
});
