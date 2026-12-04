import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

  describe("a stored message of ours that failed", () => {
    const failedRow = (
      overrides: Parameters<typeof makeMessage>[0],
      onResend?: (messageId: string) => void,
    ) => {
      const [failed] = buildTimeline(
        [
          {
            key: "m9",
            message: makeMessage({
              id: "m9",
              fromMe: true,
              status: "FAILED",
              error: {
                reason: "recipient_blocked",
                code: 131026,
                details: null,
                action: null,
              },
              ...overrides,
            }),
            send: null,
          },
        ],
        false,
      );
      return (
        <MessageRow
          entry={failed}
          deviceId="d1"
          channel="WHATSAPP_OFFICIAL"
          now={new Date("2026-01-01T15:00:00Z")}
          onRetry={() => undefined}
          onDiscard={() => undefined}
          onResend={onResend}
        />
      );
    };
    const retryButton = () =>
      screen.queryByRole("button", { name: "Tentar novamente" });

    it("says why, and sends it again by its id", async () => {
      const onResend = vi.fn();
      const onRetry = vi.fn();
      renderWithProviders(failedRow({}, onResend));

      expect(
        screen.getByText(/Este contato bloqueou o seu número\./),
      ).toBeInTheDocument();
      await userEvent.click(retryButton() as HTMLElement);
      expect(onResend).toHaveBeenCalledWith("m9");
      expect(onRetry).not.toHaveBeenCalled();
      // It is a message of the chat: there is nothing to discard.
      expect(
        document.querySelector('[data-cy="send-discard"]'),
      ).not.toBeInTheDocument();
    });

    it("offers no resend without a handler, outside the window, or once deleted", () => {
      const { rerender } = renderWithProviders(failedRow({}));
      expect(retryButton()).not.toBeInTheDocument();

      rerender(
        failedRow(
          {
            error: {
              reason: "window_closed",
              code: 131047,
              details: null,
              action: null,
            },
          },
          vi.fn(),
        ),
      );
      expect(retryButton()).not.toBeInTheDocument();

      rerender(
        failedRow(
          { deletedAt: "2026-01-01T12:00:00.000Z", deletedScope: "me" },
          vi.fn(),
        ),
      );
      expect(retryButton()).not.toBeInTheDocument();
    });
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
