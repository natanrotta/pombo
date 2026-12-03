import { describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { VirtuosoMockContext } from "react-virtuoso";
import { makeMessage } from "@/test/factories";
import { renderWithProviders } from "@/test/render";
import {
  buildTimeline,
  type TimelineEntry,
} from "@/modules/conversations/presentation/utils/timeline";
import { MessageTimeline } from "./MessageTimeline";

/** jsdom lays nothing out: Virtuoso is told the size of the screen and of a
 *  line. */
const renderTimeline = (ui: ReactElement) =>
  renderWithProviders(
    <VirtuosoMockContext.Provider
      value={{ viewportHeight: 600, itemHeight: 50 }}
    >
      {ui}
    </VirtuosoMockContext.Provider>,
  );

const manyEntries = (count: number) =>
  buildTimeline(
    Array.from({ length: count }, (_, index) => {
      const id = `m${index}`;
      return {
        key: id,
        message: makeMessage({
          id,
          fromMe: index % 3 === 0,
          sentAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(),
          content: { text: `mensagem ${index}` },
        }),
        send: null,
      };
    }),
    false,
  );

const renderEntry = (entry: TimelineEntry) => (
  <div data-cy="line">{entry.message.content?.text}</div>
);

const props = {
  label: "Mensagens com Ana",
  hasOlder: false,
  isLoadingOlder: false,
  isOlderError: false,
  onLoadOlder: () => undefined,
  renderEntry,
  sentCount: 0,
};

describe("MessageTimeline", () => {
  it("draws only a window of a few thousand messages, opening at the newest", async () => {
    const { container } = renderTimeline(
      <MessageTimeline entries={manyEntries(3_000)} {...props} />,
    );
    expect(await screen.findByText("mensagem 2999")).toBeInTheDocument();
    expect(
      screen.getByRole("log", { name: "Mensagens com Ana" }),
    ).toBeInTheDocument();
    const lines = container.querySelectorAll('[data-cy="line"]');
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.length).toBeLessThan(60);
    expect(screen.queryByText("mensagem 0")).not.toBeInTheDocument();
  });

  it("offers to try the older page again when it failed", async () => {
    const onLoadOlder = vi.fn();
    renderTimeline(
      <MessageTimeline
        entries={manyEntries(3)}
        {...props}
        hasOlder
        isOlderError
        onLoadOlder={onLoadOlder}
      />,
    );
    expect(
      screen.getByText("Não foi possível carregar as mensagens anteriores."),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Tentar novamente" }),
    );
    expect(onLoadOlder).toHaveBeenCalled();
  });
});
