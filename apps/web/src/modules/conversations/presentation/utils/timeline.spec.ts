import { describe, expect, it } from "vitest";
import { makeMessage } from "@/test/factories";
import { buildTimeline, type TimelineRow } from "./timeline";

const row = (
  id: string,
  sentAt: string,
  overrides: Parameters<typeof makeMessage>[0] = {},
): TimelineRow => ({
  key: id,
  message: makeMessage({ id, sentAt, ...overrides }),
  send: null,
});

const shape = (rows: TimelineRow[], isGroup = false) =>
  buildTimeline(rows, isGroup).map(
    ({ key, startsDay, isFirst, showAuthor }) => [
      key,
      startsDay,
      isFirst,
      showAuthor,
    ],
  );

describe("buildTimeline", () => {
  it("starts a run on a new day and on a change of side", () => {
    expect(
      shape([
        row("a", "2026-01-01T12:00:00Z"),
        row("b", "2026-01-01T12:01:00Z"),
        row("c", "2026-01-01T12:02:00Z", { fromMe: true }),
        row("d", "2026-01-02T12:00:00Z", { fromMe: true }),
      ]),
    ).toEqual([
      ["a", true, true, false],
      ["b", false, false, false],
      ["c", false, true, false],
      ["d", true, true, false],
    ]);
  });

  it("in a group, starts a run for each author and names them", () => {
    expect(
      shape(
        [
          row("a", "2026-01-01T12:00:00Z", { senderName: "Ana" }),
          row("b", "2026-01-01T12:01:00Z", { senderName: "Ana" }),
          row("c", "2026-01-01T12:02:00Z", { senderName: "Bia" }),
          row("d", "2026-01-01T12:03:00Z", { fromMe: true }),
        ],
        true,
      ),
    ).toEqual([
      ["a", true, true, true],
      ["b", false, false, false],
      ["c", false, true, true],
      ["d", false, true, false],
    ]);
  });
});
