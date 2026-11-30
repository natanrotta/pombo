import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { RecipientNumberField } from "./RecipientNumberField";

const ANA = "5511999990001";
const BETO = "5548988880002";

function setup(initial = "") {
  const onCommit = vi.fn();
  const onRemoveRecent = vi.fn();
  function Harness() {
    const [value, setValue] = useState(initial);
    return (
      <>
        <RecipientNumberField
          label="Número"
          value={value}
          onChange={setValue}
          recents={[ANA, BETO]}
          onSelectRecent={setValue}
          onRemoveRecent={onRemoveRecent}
          onCommit={() => onCommit(value)}
        />
        <button type="button">fora</button>
      </>
    );
  }
  renderWithProviders(<Harness />);
  return { onCommit, onRemoveRecent, input: screen.getByLabelText("Número") };
}

const ana = () => screen.queryByText("+55 (11) 99999-0001");
const beto = () => screen.queryByText("+55 (48) 98888-0002");

describe("RecipientNumberField", () => {
  it("a click shows every recent, even the one already in the field", async () => {
    const { input } = setup(ANA);
    await userEvent.click(input);
    await waitFor(() => expect(ana()).toBeInTheDocument());
    expect(beto()).toBeInTheDocument();
  });

  it("typing narrows the list", async () => {
    const { input } = setup();
    await userEvent.type(input, "5548");
    await waitFor(() => expect(beto()).toBeInTheDocument());
    expect(ana()).not.toBeInTheDocument();
  });

  it("a click opens the list again after it was closed", async () => {
    const { input } = setup();
    await userEvent.click(input);
    await waitFor(() => expect(ana()).toBeInTheDocument());
    await userEvent.click(ana()!);
    await waitFor(() => expect(beto()).not.toBeInTheDocument());
    expect(input).toHaveValue(ANA);

    await userEvent.click(input);
    await waitFor(() => expect(beto()).toBeInTheDocument());
  });

  it("a removed number is not saved again when the field loses focus", async () => {
    const { input, onCommit, onRemoveRecent } = setup();
    await userEvent.type(input, ANA);
    await userEvent.click(input); // shows every recent, ANA included
    await waitFor(() => expect(ana()).toBeInTheDocument());
    await userEvent.click(
      screen.getAllByRole("button", { name: "Remover das sugestões" })[0]!,
    );
    expect(onRemoveRecent).toHaveBeenCalledWith(ANA);

    await userEvent.click(screen.getByText("fora"));
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("commits what was typed on blur, and nothing when nothing was typed", async () => {
    const { input, onCommit } = setup();
    const outside = screen.getByRole("button", { name: "fora" });
    await userEvent.click(input);
    await userEvent.click(outside);
    expect(onCommit).not.toHaveBeenCalled();

    await userEvent.type(input, "11988887777");
    await userEvent.click(outside);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith("11988887777");
  });
});
