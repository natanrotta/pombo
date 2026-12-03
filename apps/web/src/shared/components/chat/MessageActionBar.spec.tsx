import { describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/render";
import { MessageActionBar } from "./MessageActionBar";

const SIX = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

describe("MessageActionBar", () => {
  it("is one stop of Tab, and the arrows move between its buttons", async () => {
    renderWithProviders(
      <MessageActionBar
        reactions={SIX}
        myReaction={null}
        onReact={vi.fn()}
        onReply={vi.fn()}
        fromMe={false}
      />,
    );
    const bar = screen.getByRole("toolbar", { name: "Ações da mensagem" });
    await userEvent.tab();
    const react = within(bar).getByRole("button", { name: "Reagir" });
    expect(react).toHaveFocus();
    expect(
      within(bar).getByRole("button", { name: "Responder" }),
    ).toHaveAttribute("tabindex", "-1");

    await userEvent.keyboard("{ArrowRight}");
    expect(
      within(bar).getByRole("button", { name: "Responder" }),
    ).toHaveFocus();
    await userEvent.keyboard("{End}");
    expect(
      within(bar).getByRole("button", { name: "Mais ações" }),
    ).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    expect(react).toHaveFocus();
  });

  it("puts the message's own actions first in its menu, disabled when they cannot be done", async () => {
    const onPublic = vi.fn();
    renderWithProviders(
      <MessageActionBar
        reactions={[]}
        myReaction={null}
        onCopy={vi.fn()}
        fromMe={false}
        menuItems={[
          {
            value: "reply-public",
            label: "Responder em público",
            icon: () => null,
            onSelect: onPublic,
          },
          {
            value: "reply-private",
            label: "Responder no privado",
            icon: () => null,
            onSelect: vi.fn(),
            disabled: true,
          },
        ]}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Mais ações" }));
    const items = await screen.findAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "Responder em público",
      "Responder no privado",
      "Copiar texto",
    ]);
    expect(items[1]).toHaveAttribute("data-disabled");
    await userEvent.click(items[0]!);
    expect(onPublic).toHaveBeenCalledOnce();
  });

  it("picks a reaction, ours pressed, and gives the focus back on Esc", async () => {
    const onReact = vi.fn();
    renderWithProviders(
      <MessageActionBar
        reactions={SIX}
        myReaction="❤"
        onReact={onReact}
        fromMe
      />,
    );
    const react = screen.getByRole("button", { name: "Reagir" });
    await userEvent.click(react);
    const picker = await screen.findByRole("toolbar", { name: "Reações" });
    const heart = within(picker).getByRole("button", { name: "❤️" });
    expect(heart).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(heart).toHaveFocus());

    await userEvent.keyboard("{ArrowRight}");
    expect(within(picker).getByRole("button", { name: "😂" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("toolbar", { name: "Reações" })).toBeNull(),
    );
    expect(react).toHaveFocus();
    expect(onReact).not.toHaveBeenCalled();

    await userEvent.click(react);
    await userEvent.click(
      within(await screen.findByRole("toolbar", { name: "Reações" })).getByRole(
        "button",
        { name: "👍" },
      ),
    );
    expect(onReact).toHaveBeenCalledWith("👍");
  });

  it("lists reply, react, copy and the delete the message allows", async () => {
    const onCopy = vi.fn();
    const onDelete = vi.fn();
    renderWithProviders(
      <MessageActionBar
        reactions={SIX}
        myReaction={null}
        onReact={vi.fn()}
        onReply={vi.fn()}
        onCopy={onCopy}
        deleteScopes={["everyone", "me"]}
        onDelete={onDelete}
        fromMe
      />,
    );
    const more = screen.getByRole("button", { name: "Mais ações" });
    await userEvent.click(more);
    const items = await screen.findAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "Responder",
      "Reagir",
      "Copiar texto",
      "Apagar para todos",
      "Apagar para mim",
    ]);
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Copiar texto" }),
    );
    expect(onCopy).toHaveBeenCalled();

    await userEvent.click(more);
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Apagar para todos" }),
    );
    expect(onDelete).toHaveBeenCalledWith("everyone", more);
  });

  it("offers only what it is given", async () => {
    renderWithProviders(
      <MessageActionBar
        reactions={[]}
        myReaction={null}
        onCopy={vi.fn()}
        deleteScopes={["me"]}
        onDelete={vi.fn()}
        fromMe={false}
      />,
    );
    expect(screen.queryByRole("button", { name: "Reagir" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Responder" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Mais ações" }));
    const items = await screen.findAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "Copiar texto",
      "Apagar para mim",
    ]);
  });

  it("keeps its stop of Tab when fewer buttons are offered", async () => {
    const props = {
      reactions: SIX,
      myReaction: null,
      onReact: vi.fn(),
      onReply: vi.fn(),
      fromMe: false,
    };
    const { rerender } = renderWithProviders(<MessageActionBar {...props} />);
    await userEvent.tab();
    await userEvent.keyboard("{End}");
    // The window closed: no reaction, no reply.
    rerender(
      <MessageActionBar {...props} reactions={[]} onReply={undefined} />,
    );
    expect(screen.getByRole("button", { name: "Mais ações" })).toHaveAttribute(
      "tabindex",
      "0",
    );
  });
});
