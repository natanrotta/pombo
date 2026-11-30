import { expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import {
  INITIAL_SANDBOX_FORM,
  type SandboxForm,
} from "@/modules/messaging/presentation/utils/sandboxForm";
import { SandboxMessageFields } from "./SandboxMessageFields";

it.each<[keyof SandboxForm, Partial<SandboxForm>, number]>([
  ["text", { messageType: "text" }, 4096],
  // " (20/20)" also counts.
  ["text", { messageType: "text", count: 20 }, 4088],
  ["caption", { messageType: "document" }, 1024],
  ["fileName", { messageType: "document" }, 240],
])("says how long the %s can be (case %#)", (field, form, max) => {
  renderWithProviders(
    <SandboxMessageFields
      formData={{
        ...INITIAL_SANDBOX_FORM,
        deviceType: "WHATSAPP_OFFICIAL",
        ...form,
      }}
      errors={{ [field]: "tooLong" }}
      onChange={vi.fn()}
    />,
  );
  expect(screen.getByText(`Use até ${max} caracteres.`)).toBeInTheDocument();
});
