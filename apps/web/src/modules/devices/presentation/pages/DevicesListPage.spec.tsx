import { expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { makeOfficialDevice } from "@/test/factories";
import { renderWithProviders } from "@/test/render";

const { devices, dialog } = vi.hoisted(() => ({
  devices: { list: vi.fn(), delete: vi.fn() },
  dialog: vi.fn(),
}));
vi.mock("@/core/di/repositories", () => ({
  repositories: {
    devices,
    messaging: { getQueueSummary: () => Promise.resolve({ pending: 0 }) },
  },
}));
// jsdom has no closing animation, so look at what the dialog is given.
vi.mock("@/shared/components/ui/ConfirmDialog", async (importOriginal) => {
  const original =
    await importOriginal<
      typeof import("@/shared/components/ui/ConfirmDialog")
    >();
  return {
    ConfirmDialog: (props: Parameters<typeof original.ConfirmDialog>[0]) => {
      dialog(props);
      return <original.ConfirmDialog {...props} />;
    },
  };
});

const { DevicesListPage } = await import("./DevicesListPage");

it("the text of the delete dialog stays the same while it closes", async () => {
  devices.list.mockResolvedValue([makeOfficialDevice()]);
  devices.delete.mockResolvedValue(undefined);
  renderWithProviders(<DevicesListPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Ações" }));
  await userEvent.click(
    await screen.findByRole("menuitem", { name: "Excluir" }),
  );
  const confirm = within(await screen.findByRole("alertdialog"));
  dialog.mockClear();
  await userEvent.click(confirm.getByRole("button", { name: "Excluir" }));

  await waitFor(() =>
    expect(devices.delete).toHaveBeenCalledWith(
      expect.objectContaining({ id: "o1", type: "WHATSAPP_OFFICIAL" }),
    ),
  );
  const closing = dialog.mock.calls
    .map(([props]) => props)
    .filter(({ title, isOpen }) => /Excluir/.test(title) && !isOpen);
  expect(closing).not.toHaveLength(0);
  for (const { description } of closing) {
    expect(description).toContain("conta da Meta");
  }
});
