import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ErrorCodes, type MessageStatus } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { makeMessage } from "@/test/factories";
import type { ChatMessage } from "@/modules/conversations/domain/entities/Conversation";

const { conversations, messaging, notify } = vi.hoisted(() => ({
  conversations: { react: vi.fn() },
  messaging: { getSent: vi.fn() },
  notify: { showError: vi.fn(), showSuccess: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({
  repositories: { conversations, messaging },
}));
vi.mock("@/shared/hooks/useNotify", () => ({ useNotify: () => notify }));

const { useMessageReactions } = await import("./useMessageReactions");

const theirs = (reactions: ChatMessage["reactions"] = []) =>
  makeMessage({ id: "m1", reactions });
const OURS_THUMB = {
  emoji: "👍",
  fromMe: true,
  senderName: null,
  reactedAt: "2026-01-01T00:00:00.000Z",
};

function setup(messages: ChatMessage[]) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(
    ({ list }: { list: ChatMessage[] }) => useMessageReactions("d1", list),
    { wrapper, initialProps: { list: messages } },
  );
}

/** The status of each queued reaction, as the API answers it. */
let statuses: Record<string, MessageStatus>;
const NOT_DELIVERED = "A reação não chegou à pessoa.";
const queued = (messageId: string) => ({ messageId, status: "PENDING" });

beforeEach(() => {
  vi.resetAllMocks();
  statuses = {};
  messaging.getSent.mockImplementation((_device: string, id: string) =>
    Promise.resolve({ messageId: id, status: statuses[id] ?? "PENDING" }),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useMessageReactions", () => {
  it("shows the choice at once, then gives way to the conversation once it says the same", async () => {
    conversations.react.mockResolvedValue({
      messageId: "q1",
      status: "PENDING",
    });
    const message = theirs();
    const { result, rerender } = setup([message]);

    act(() => result.current.react(message, "❤️"));
    expect(result.current.chosenOf("m1")).toBe("❤️");
    await waitFor(() => expect(conversations.react).toHaveBeenCalled());
    const [device, id, emoji, key] = conversations.react.mock.calls[0];
    expect([device, id, emoji]).toEqual(["d1", "m1", "❤️"]);
    expect(key).toEqual(expect.any(String));

    // Not yet: the conversation has not got it.
    await waitFor(() => expect(messaging.getSent).toHaveBeenCalled());
    expect(result.current.chosenOf("m1")).toBe("❤️");

    // Without the variation selector, as WhatsApp sends it back: the same.
    rerender({ list: [theirs([{ ...OURS_THUMB, emoji: "❤" }])] });
    await waitFor(() => expect(result.current.chosenOf("m1")).toBeUndefined());
  });

  it("takes ours back when the same is picked, and changes it for another", async () => {
    conversations.react.mockResolvedValue({
      messageId: "q1",
      status: "PENDING",
    });
    const message = theirs([OURS_THUMB]);
    const { result } = setup([message]);

    act(() => result.current.react(message, "👍"));
    expect(result.current.chosenOf("m1")).toBe("");
    act(() => result.current.react(message, "😂"));
    expect(result.current.chosenOf("m1")).toBe("😂");
    await waitFor(() => expect(conversations.react).toHaveBeenCalledTimes(2));
    expect(conversations.react.mock.calls.map((call) => call[2])).toEqual([
      "",
      "😂",
    ]);
    const keys = conversations.react.mock.calls.map((call) => call[3]);
    expect(new Set(keys).size).toBe(2);
  });

  it("puts back what the conversation says, and tells why, when refused", async () => {
    conversations.react.mockRejectedValue(
      new AppError("Closed", ErrorCodes.WINDOW_CLOSED, 422),
    );
    const message = theirs();
    const { result } = setup([message]);

    act(() => result.current.react(message, "👍"));
    expect(result.current.chosenOf("m1")).toBe("👍");
    await waitFor(() => expect(result.current.chosenOf("m1")).toBeUndefined());
    expect(notify.showError).toHaveBeenCalledWith(
      null,
      expect.stringContaining("24"),
    );
  });

  it("puts it back when the channel did not deliver it", async () => {
    conversations.react.mockResolvedValue({
      messageId: "q1",
      status: "PENDING",
    });
    statuses.q1 = "FAILED";
    const message = theirs();
    const { result } = setup([message]);

    act(() => result.current.react(message, "👍"));
    await waitFor(() => expect(result.current.chosenOf("m1")).toBeUndefined());
    expect(notify.showError).toHaveBeenCalledWith(null, NOT_DELIVERED);
  });

  it("a later choice is never undone by an earlier one that failed", async () => {
    let refuse!: (error: unknown) => void;
    conversations.react
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            refuse = reject;
          }),
      )
      .mockResolvedValueOnce({ messageId: "q2", status: "PENDING" });
    const message = theirs();
    const { result } = setup([message]);

    act(() => result.current.react(message, "👍"));
    act(() => result.current.react(message, "😂"));
    await waitFor(() => expect(conversations.react).toHaveBeenCalledTimes(2));
    await act(async () =>
      refuse(new AppError("No", ErrorCodes.VALIDATION_ERROR, 400)),
    );
    expect(result.current.chosenOf("m1")).toBe("😂");
  });

  it("no longer drawn two minutes after the API took it, and a later failure is still said", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    conversations.react.mockResolvedValue(queued("q1"));
    const message = theirs();
    const { result } = setup([message]);

    act(() => result.current.react(message, "👍"));
    await waitFor(() => expect(messaging.getSent).toHaveBeenCalled());
    await act(() => vi.advanceTimersByTimeAsync(119_000));
    expect(result.current.chosenOf("m1")).toBe("👍");
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(result.current.chosenOf("m1")).toBeUndefined();

    statuses.q1 = "FAILED";
    await act(() => vi.advanceTimersByTimeAsync(600_000));
    await waitFor(() =>
      expect(notify.showError).toHaveBeenCalledWith(null, NOT_DELIVERED),
    );
    expect(notify.showError).toHaveBeenCalledTimes(1);
  });

  it("picked again after the API took it, it is a new intent with a new key", async () => {
    conversations.react
      .mockResolvedValueOnce(queued("q1"))
      .mockResolvedValueOnce(queued("q2"));
    const message = theirs();
    const { result } = setup([message]);

    act(() => result.current.react(message, "👍"));
    await waitFor(() => expect(messaging.getSent).toHaveBeenCalled());
    act(() => result.current.react(message, "😂"));
    await waitFor(() => expect(conversations.react).toHaveBeenCalledTimes(2));
    const [first, second] = conversations.react.mock.calls.map(
      (call) => call[3] as string,
    );
    expect(second).not.toBe(first);
  });

  it("an earlier reaction the channel did not deliver never undoes a newer one", async () => {
    let answerSecond!: () => void;
    conversations.react
      .mockResolvedValueOnce(queued("q1"))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answerSecond = () => resolve(queued("q2"));
          }),
      );
    const message = theirs();
    const { result } = setup([message]);

    act(() => result.current.react(message, "👍"));
    await waitFor(() => expect(messaging.getSent).toHaveBeenCalled());
    act(() => result.current.react(message, "😂"));
    statuses.q1 = "FAILED";
    // Asked again every 2 s while it is fresh.
    await waitFor(
      () => expect(notify.showError).toHaveBeenCalledWith(null, NOT_DELIVERED),
      { timeout: 4_000 },
    );
    expect(result.current.chosenOf("m1")).toBe("😂");
    await act(async () => answerSecond());
    expect(result.current.chosenOf("m1")).toBe("😂");
  });

  it("taken back before it went out, it never flashes back", async () => {
    conversations.react
      .mockResolvedValueOnce(queued("q1"))
      .mockResolvedValueOnce(queued("q2"));
    const message = theirs();
    const { result, rerender } = setup([message]);

    act(() => result.current.react(message, "👍"));
    await waitFor(() => expect(conversations.react).toHaveBeenCalledTimes(1));
    act(() => result.current.react(message, "👍"));
    await waitFor(() => expect(conversations.react).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(messaging.getSent).toHaveBeenCalledWith(
        "d1",
        "q2",
        expect.anything(),
      ),
    );

    // Read again before the first went out: no reaction yet, as the second
    // asks, but the first is still to come.
    rerender({ list: [theirs()] });
    expect(result.current.chosenOf("m1")).toBe("");

    // The first went out, and the conversation shows it for a moment.
    statuses.q1 = "SERVER_ACK";
    await waitFor(
      () => expect(messaging.getSent.mock.results.length).toBeGreaterThan(2),
      { timeout: 4_000 },
    );
    rerender({ list: [theirs([OURS_THUMB])] });
    expect(result.current.chosenOf("m1")).toBe("");

    // Then the second: the conversation says what was chosen.
    statuses.q2 = "SERVER_ACK";
    rerender({ list: [theirs()] });
    await waitFor(() => expect(result.current.chosenOf("m1")).toBeUndefined(), {
      timeout: 4_000,
    });
  });
});
