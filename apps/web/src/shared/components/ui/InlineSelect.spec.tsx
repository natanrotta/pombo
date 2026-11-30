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
