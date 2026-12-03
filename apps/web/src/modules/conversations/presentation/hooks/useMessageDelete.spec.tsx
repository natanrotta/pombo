import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { MessageStatus } from "@pingo/shared-types";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { queryKeys } from "@/core/query/queryKeys";
import { makeMessage } from "@/test/factories";
import type { ChatMessage } from "@/modules/conversations/domain/entities/Conversation";
import type { MessagesCache } from "@/modules/conversations/presentation/utils/messageCache";

const { conversations, messaging, notify } = vi.hoisted(() => ({
  conversations: {
    deleteMessage: vi.fn(),
    listMessages: vi.fn(),
    findMessage: vi.fn(),
  },
  messaging: { getSent: vi.fn() },
  notify: { showError: vi.fn(), showSuccess: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({
  repositories: { conversations, messaging },
}));
vi.mock("@/shared/hooks/useNotify", () => ({ useNotify: () => notify }));

const { useMessageDelete } = await import("./useMessageDelete");
const { readChatChanges } = await import("./chatHeadReads");

const CHAT = { id: "c1", deviceId: "d1" };
const message = makeMessage({
  id: "m1",
  content: { text: "segredo" },
  reactions: [
    { emoji: "👍", fromMe: false, senderName: "Ana", reactedAt: "t" },
  ],
});
const ours = { ...message, fromMe: true };
/** As the API keeps it once deleted for me. */
const deletedRow: ChatMessage = {
  ...message,
  content: {},
  media: null,
  reactions: [],
  deletedAt: "2026-01-01T12:01:00.000Z",
  deletedScope: "me",
};
const NOT_DELETED = "O WhatsApp não apagou a mensagem para todos.";

const pageOf = (messages: ChatMessage[]) => ({
  messages,
  nextBefore: null,
  nextAfter: null,
  windowClosesAt: null,
  serverTime: "2026-01-01T00:00:00.000Z",
});

/** The status of each queued delete, as the API answers it. */
let statuses: Record<string, MessageStatus>;

function setup(messages: ChatMessage[]) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const cache: MessagesCache = {
    pages: [{ ...pageOf(messages), receivedAt: 0 }],
    pageParams: [null],
  };
  client.setQueryData(queryKeys.conversations.messages("c1"), cache);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const hook = renderHook(
    ({ list }: { list: ChatMessage[] }) => useMessageDelete(CHAT, list),
    { wrapper, initialProps: { list: messages } },
  );
  const cached = () =>
    client.getQueryData<MessagesCache>(queryKeys.conversations.messages("c1"))
      ?.pages[0].messages[0];
  return { ...hook, client, cached };
}

const keysAsked = () =>
  conversations.deleteMessage.mock.calls.map((call) => call[3] as string);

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

describe("useMessageDelete", () => {
  it("for me: the bubble is the deleted one at once, with nothing of what it said", async () => {
    conversations.deleteMessage.mockResolvedValue(null);
    conversations.listMessages.mockResolvedValue(pageOf([deletedRow]));
    const { result, cached } = setup([message]);

    act(() => result.current.remove(message, "me"));
    expect(result.current.isDeleting("m1")).toBe(true);
    await waitFor(() => expect(result.current.isDeleting("m1")).toBe(false));
    expect(conversations.deleteMessage).toHaveBeenCalledWith(
      "d1",
      "m1",
      "me",
      expect.any(String),
    );
    expect(cached()).toMatchObject({
      id: "m1",
      content: {},
      media: null,
      reactions: [],
      deletedScope: "me",
    });
    expect(cached()?.deletedAt).toEqual(expect.any(String));
    expect(notify.showSuccess).toHaveBeenCalledWith("Mensagem apagada");
    // Its release reads the newest page again: the API's word confirms it.
    await waitFor(() =>
      expect(conversations.listMessages).toHaveBeenCalledTimes(1),
    );
  });

  it("for me: a read of the newest page on its way never brings back what it said", async () => {
    // A live event read the newest page just before the delete was asked.
    let answerStale!: () => void;
    conversations.listMessages
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answerStale = () => resolve(pageOf([message]));
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answerRelease = () => resolve(pageOf([deletedRow]));
          }),
      );
    let answerRelease!: () => void;
    let answerDelete!: () => void;
    conversations.deleteMessage.mockImplementation(
      () =>
        new Promise((resolve) => {
          answerDelete = () => resolve(null);
        }),
    );
    const { result, client, cached } = setup([message]);
    const staleRead = readChatChanges(client, "d1", "c1", {
      head: true,
      older: new Set(),
    });
    await waitFor(() =>
      expect(conversations.listMessages).toHaveBeenCalledTimes(1),
    );

    act(() => result.current.remove(message, "me"));
    await waitFor(() => expect(conversations.deleteMessage).toHaveBeenCalled());
    await act(async () => answerDelete());
    await waitFor(() => expect(cached()?.deletedScope).toBe("me"));

    // The old page arrives after the delete: it is not written.
    await act(async () => {
      answerStale();
      await staleRead;
    });
    expect(cached()?.content).toEqual({});
    expect(cached()?.deletedScope).toBe("me");

    // The release reads the newest page again, after the old one.
    await waitFor(() =>
      expect(conversations.listMessages).toHaveBeenCalledTimes(2),
    );
    await act(async () => answerRelease());
    expect(cached()).toEqual(deletedRow);
  });

  it("for everyone: being deleted until the conversation shows it deleted", async () => {
    conversations.deleteMessage.mockResolvedValue({
      messageId: "q1",
      status: "PENDING",
    });
    const { result, rerender } = setup([ours]);

    act(() => result.current.remove(ours, "everyone"));
    await waitFor(() => expect(messaging.getSent).toHaveBeenCalled());
    expect(result.current.isDeleting("m1")).toBe(true);
    expect(notify.showSuccess).not.toHaveBeenCalled();

    rerender({
      list: [{ ...ours, deletedAt: "t", deletedScope: "everyone" }],
    });
    await waitFor(() => expect(result.current.isDeleting("m1")).toBe(false));
    expect(notify.showSuccess).toHaveBeenCalledWith("Mensagem apagada");
  });

  it("for everyone: says so when WhatsApp did not do it", async () => {
    conversations.deleteMessage.mockResolvedValue({
      messageId: "q1",
      status: "PENDING",
    });
    statuses.q1 = "FAILED";
    const { result } = setup([ours]);

    act(() => result.current.remove(ours, "everyone"));
    await waitFor(() => expect(result.current.isDeleting("m1")).toBe(false));
    expect(notify.showError).toHaveBeenCalledWith(null, NOT_DELETED);
  });

  it("for everyone: no longer marked after two minutes, and a later failure is still said", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    conversations.deleteMessage.mockResolvedValue({
      messageId: "q1",
      status: "PENDING",
    });
    const { result } = setup([ours]);

    act(() => result.current.remove(ours, "everyone"));
    await waitFor(() => expect(messaging.getSent).toHaveBeenCalled());
    await act(() => vi.advanceTimersByTimeAsync(119_000));
    expect(result.current.isDeleting("m1")).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(result.current.isDeleting("m1")).toBe(false);
    expect(notify.showError).not.toHaveBeenCalled();

    // The number was away; WhatsApp gave up on it ten minutes later.
    statuses.q1 = "FAILED";
    await act(() => vi.advanceTimersByTimeAsync(600_000));
    await waitFor(() =>
      expect(notify.showError).toHaveBeenCalledWith(null, NOT_DELETED),
    );
    expect(notify.showError).toHaveBeenCalledTimes(1);
  });

  it("for everyone: asked again after the API took it, it is a new intent with a new key", async () => {
    conversations.deleteMessage
      .mockResolvedValueOnce({ messageId: "q1", status: "PENDING" })
      .mockResolvedValueOnce({ messageId: "q2", status: "PENDING" });
    const { result } = setup([ours]);

    act(() => result.current.remove(ours, "everyone"));
    await waitFor(() => expect(messaging.getSent).toHaveBeenCalled());
    act(() => result.current.remove(ours, "everyone"));
    await waitFor(() =>
      expect(conversations.deleteMessage).toHaveBeenCalledTimes(2),
    );
    const [first, second] = keysAsked();
    expect(second).not.toBe(first);
  });

  it("a failure of an earlier intent never undoes a newer one on its way", async () => {
    let answerSecond!: () => void;
    conversations.deleteMessage
      .mockResolvedValueOnce({ messageId: "q1", status: "PENDING" })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answerSecond = () =>
              resolve({ messageId: "q2", status: "PENDING" });
          }),
      );
    const { result } = setup([ours]);

    act(() => result.current.remove(ours, "everyone"));
    await waitFor(() => expect(messaging.getSent).toHaveBeenCalled());
    act(() => result.current.remove(ours, "everyone"));
    await waitFor(() =>
      expect(conversations.deleteMessage).toHaveBeenCalledTimes(2),
    );

    statuses.q1 = "FAILED";
    // Asked again every 2 s while it is fresh.
    await waitFor(
      () => expect(notify.showError).toHaveBeenCalledWith(null, NOT_DELETED),
      { timeout: 4_000 },
    );
    expect(result.current.isDeleting("m1")).toBe(true);
    await act(async () => answerSecond());
    expect(result.current.isDeleting("m1")).toBe(true);
  });

  it("asks again with the same key after no answer, and a new one after a refusal", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    conversations.deleteMessage.mockRejectedValue(
      new AppError("Down", "UNKNOWN_ERROR", 503),
    );
    conversations.listMessages.mockResolvedValue(pageOf([message]));
    const { result, cached } = setup([message]);

    act(() => result.current.remove(message, "me"));
    await act(() => vi.advanceTimersByTimeAsync(1_500));
    await waitFor(() => expect(result.current.isDeleting("m1")).toBe(false));
    expect(notify.showError).toHaveBeenCalledWith(
      null,
      "O servidor não respondeu. Tente de novo: a ação não se repete.",
    );
    expect(cached()?.deletedAt).toBeNull();

    conversations.deleteMessage.mockRejectedValue(
      new AppError("Gone", ErrorCodes.MESSAGE_NOT_FOUND, 404),
    );
    act(() => result.current.remove(message, "me"));
    await waitFor(() => expect(result.current.isDeleting("m1")).toBe(false));
    conversations.deleteMessage.mockResolvedValue(null);
    act(() => result.current.remove(message, "me"));
    await waitFor(() => expect(result.current.isDeleting("m1")).toBe(false));

    const keys = keysAsked();
    // Two tries of the first ask, the second ask: one key; then a new one.
    expect(keys).toHaveLength(4);
    expect(new Set(keys.slice(0, 3)).size).toBe(1);
    expect(keys[3]).not.toBe(keys[0]);
  });
});
