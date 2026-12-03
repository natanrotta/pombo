import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { CopyField } from "./CopyField";

describe("CopyField", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("shows the display value and copies the real one", async () => {
    const user = userEvent.setup();
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue();
    const onCopied = vi.fn();
    renderWithProviders(
      <CopyField
        value="pgo_secret"
        displayValue="pgo_…ret"
        copyLabel="Copiar token"
        onCopied={onCopied}
      />,
    );

    expect(screen.getByText("pgo_…ret")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Copiar token" }));

    expect(writeText).toHaveBeenCalledWith("pgo_secret");
    expect(onCopied).toHaveBeenCalledOnce();
    expect(screen.getByText("Copiado!")).toBeInTheDocument();
  });

  it("goes back to rest after a moment", async () => {
    vi.useFakeTimers();
    vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    renderWithProviders(<CopyField value="abc" />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copiar" }));
    });
    expect(screen.getByText("Copiado!")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1700);
    });
    expect(screen.queryByText("Copiado!")).not.toBeInTheDocument();
  });

  it("says so when the clipboard refuses", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(
      new Error("denied"),
    );
    const onCopied = vi.fn();
    renderWithProviders(<CopyField value="abc" onCopied={onCopied} />);

    await user.click(screen.getByRole("button", { name: "Copiar" }));

    expect(onCopied).not.toHaveBeenCalled();
    expect(screen.queryByText("Copiado!")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Não foi possível copiar",
    );
  });
});
