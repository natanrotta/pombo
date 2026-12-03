import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { makeMessage } from "@/test/factories";
import { renderWithProviders } from "@/test/render";
import { buildTimeline } from "@/modules/conversations/presentation/utils/timeline";
import {
  MessageRow,
  type MessageActionHandlers,
  type RowHighlight,
} from "./MessageRow";

const [entry] = buildTimeline(
  [{ key: "m1", message: makeMessage({ id: "m1" }), send: null }],
  false,
);

const row = (highlight: RowHighlight | undefined, onReached = vi.fn()) => (
  <MessageRow
    entry={entry}
    deviceId="d1"
    channel="WHATSAPP"
    now={new Date("2026-01-01T15:00:00Z")}
    onRetry={() => undefined}
    onDiscard={() => undefined}
    highlight={highlight}
    onReached={onReached}
  />
);

const lineOf = () =>
  document.querySelector<HTMLElement>('[data-cy="chat-row"]');

describe("MessageRow", () => {
  it("takes the focus once per jump from a quote, and says it was reached", () => {
    const onReached = vi.fn();
    const { rerender } = renderWithProviders(
      row({ id: 1, isReached: false }, onReached),
    );

    expect(lineOf()).toHaveFocus();
    expect(lineOf()).toHaveAttribute("data-highlighted", "true");
    expect(onReached).toHaveBeenCalledOnce();
    expect(onReached).toHaveBeenCalledWith(1);

    // The same jump drawn again does not ask for the focus again.
    lineOf()?.blur();
    rerender(row({ id: 1, isReached: false }, onReached));
    expect(lineOf()).not.toHaveFocus();
    expect(onReached).toHaveBeenCalledOnce();

    // A new jump to the same line does.
    rerender(row({ id: 2, isReached: false }, onReached));
    expect(lineOf()).toHaveFocus();
    expect(onReached).toHaveBeenLastCalledWith(2);
  });

  it("stays tinted without taking the focus back when the list draws it again", () => {
    const onReached = vi.fn();
    const first = renderWithProviders(row({ id: 1, isReached: false }));
    first.unmount();

    // It left the list's window and came back while still tinted.
    renderWithProviders(row({ id: 1, isReached: true }, onReached));
    expect(lineOf()).toHaveAttribute("data-highlighted", "true");
    expect(lineOf()).not.toHaveFocus();
    expect(onReached).not.toHaveBeenCalled();
  });

  describe("the actions bar", () => {
    const handlers: MessageActionHandlers = {
      context: {
        channel: "WHATSAPP",
        canWrite: true,
        isWindowOpen: true,
        clockOffset: 0,
      },
      onReact: vi.fn(),
      onQuote: vi.fn(),
      onCopy: vi.fn(),
      onDelete: vi.fn(),
    };
    const withActions = (
      extra: { chosenReaction?: string; isDeleting?: boolean } = {},
    ) => (
      <MessageRow
        entry={entry}
        deviceId="d1"
        channel="WHATSAPP"
        now={new Date("2026-01-01T15:00:00Z")}
        onRetry={() => undefined}
        onDiscard={() => undefined}
        messageActions={handlers}
        {...extra}
      />
    );

    it("sits beside a stored message, and none without handlers", () => {
      const { rerender } = renderWithProviders(withActions());
      expect(
        screen.getByRole("toolbar", { name: "Ações da mensagem" }),
      ).toBeInTheDocument();
      rerender(row(undefined));
      expect(
        screen.queryByRole("toolbar", { name: "Ações da mensagem" }),
      ).not.toBeInTheDocument();
    });

    it("shows ours as just chosen, counted once", () => {
      renderWithProviders(withActions({ chosenReaction: "😂" }));
      expect(screen.getByLabelText(/Reações: .*😂/)).toBeInTheDocument();
    });

    it("is marked while being deleted, with no actions", () => {
      renderWithProviders(withActions({ isDeleting: true }));
      expect(screen.getByRole("status")).toHaveTextContent("Apagando…");
      expect(
        screen.queryByRole("toolbar", { name: "Ações da mensagem" }),
      ).not.toBeInTheDocument();
    });
  });
});
