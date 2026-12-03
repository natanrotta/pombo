import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import { makeMessage } from "@/test/factories";
import type { ChatMessage } from "@/modules/conversations/domain/entities/Conversation";

const { messaging, official, heads } = vi.hoisted(() => ({
  messaging: { send: vi.fn(), getSent: vi.fn() },
  official: { send: vi.fn() },
  heads: { holdChatHead: vi.fn(), releaseChatHead: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({
  repositories: { messaging, official },
}));
vi.mock(
  "@/modules/conversations/presentation/hooks/chatHeadReads",
  () => heads,
);

const { useChatSends } = await import("./useChatSends");
const { ChatSendsProvider } =
  await import("@/modules/conversations/presentation/context/ChatSendsProvider");

const TEXT = {
  kind: "channel" as const,
  message: { type: "text" as const, text: "oi" },
};
const PREVIEW = { type: "text" as const, content: { text: "oi" } };

interface Props {
  chatId: string;
  messages: ChatMessage[];
}

function setup(initialProps: Props = { chatId: "c1", messages: [] }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ChatSendsProvider>{children}</ChatSendsProvider>
    </QueryClientProvider>
  );
  return renderHook(
    ({ chatId, messages }: Props) =>
      useChatSends({ id: chatId, deviceId: "d1" }, messages),
    { wrapper, initialProps },
  );
}

const keysSent = () =>
  messaging.send.mock.calls.map((call) => call[2] as string);

/** A promise the test settles. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.resetAllMocks();
  heads.releaseChatHead.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useChatSends", () => {
  it("shows a send at once, keyed by its idempotency key, and holds the newest page while it posts", async () => {
    messaging.send.mockResolvedValue({ messageId: "srv1", status: "PENDING" });
    const { result } = setup();

    act(() => result.current.send(TEXT, PREVIEW, null));
    expect(result.current.pending).toHaveLength(1);
    const [row] = result.current.pending;
    expect(row.phase).toBe("posting");

    await waitFor(() =>
      expect(result.current.pending[0].phase).toBe("accepted"),
    );
    expect(messaging.send).toHaveBeenCalledWith(
      "d1",
      { to: { chatId: "c1" }, message: { type: "text", text: "oi" } },
      row.key,
    );
    expect(heads.holdChatHead).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(heads.releaseChatHead).toHaveBeenCalledWith(
        expect.anything(),
        "d1",
        "c1",
      ),
    );
  });

  it("becomes the stored message in the same line, never twice", async () => {
    messaging.send.mockResolvedValue({ messageId: "srv1", status: "PENDING" });
    const { result, rerender } = setup();
    act(() => result.current.send(TEXT, PREVIEW, null));
    const { key } = result.current.pending[0];
    await waitFor(() =>
      expect(result.current.pending[0].messageId).toBe("srv1"),
    );

    rerender({
      chatId: "c1",
      messages: [makeMessage({ id: "srv1", fromMe: true })],
    });
    await waitFor(() => expect(result.current.pending).toHaveLength(0));
    expect(result.current.keyOf({ id: "srv1" })).toBe(key);
    expect(result.current.keyOf({ id: "other" })).toBe("other");
  });

  it("on the QR code, becomes the message the chat stored under its own id, in groups too", async () => {
    messaging.send.mockResolvedValue({ messageId: "out1", status: "PENDING" });
    messaging.getSent.mockResolvedValue({
      messageId: "out1",
      storedMessageId: "stored1",
      chatId: "c1",
      status: "SERVER_ACK",
      failureReason: null,
      error: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    const { result, rerender } = setup();
    act(() => result.current.send(TEXT, PREVIEW, null));
    const { key } = result.current.pending[0];
    await waitFor(() =>
      expect(result.current.pending[0].messageId).toBe("out1"),
    );

    // The live event brings the stored message, with an id of the connector.
    rerender({
      chatId: "c1",
      messages: [makeMessage({ id: "stored1", fromMe: true })],
    });
    await waitFor(() => expect(result.current.pending).toHaveLength(0));
    expect(result.current.keyOf({ id: "stored1" })).toBe(key);
    expect(messaging.getSent).toHaveBeenCalledWith(
      "d1",
      "out1",
      expect.anything(),
    );
  });

  it("stays one row while the stored id is not known yet", async () => {
    messaging.send.mockResolvedValue({ messageId: "out1", status: "PENDING" });
    messaging.getSent.mockResolvedValue({
      messageId: "out1",
      storedMessageId: null,
      chatId: null,
      status: "SENDING",
      failureReason: null,
      error: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    const { result, rerender } = setup();
    act(() => result.current.send(TEXT, PREVIEW, null));
    await waitFor(() =>
      expect(result.current.pending[0].phase).toBe("accepted"),
    );
    // Somebody else's message is no reason to settle it.
    rerender({
      chatId: "c1",
      messages: [makeMessage({ id: "other", fromMe: true })],
    });
    await waitFor(() => expect(messaging.getSent).toHaveBeenCalled());
    expect(result.current.pending).toHaveLength(1);
  });

  it("tries a refused send again with the same key, so it goes out once", async () => {
    messaging.send
      .mockRejectedValueOnce(
        new AppError("x", ErrorCodes.TOO_MANY_REQUESTS, 429),
      )
      .mockResolvedValue({ messageId: "srv1", status: "PENDING" });
    const { result } = setup();
    act(() => result.current.send(TEXT, PREVIEW, null));
    await waitFor(() =>
      expect(result.current.pending[0].phase).toBe("refused"),
    );
    expect(result.current.pending[0].errorCode).toBe(
      ErrorCodes.TOO_MANY_REQUESTS,
    );

    act(() => result.current.retry(result.current.pending[0].key));
    await waitFor(() =>
      expect(result.current.pending[0].phase).toBe("accepted"),
    );
    expect(new Set(keysSent()).size).toBe(1);
  });

  it("sends again as a new message what the channel did not deliver", async () => {
    messaging.send
      .mockResolvedValueOnce({ messageId: "srv1", status: "PENDING" })
      .mockResolvedValue({ messageId: "srv2", status: "PENDING" });
    messaging.getSent.mockResolvedValue({
      messageId: "srv1",
      storedMessageId: null,
      chatId: "c1",
      status: "FAILED",
      failureReason: "not_on_whatsapp",
      error: null,
      createdAt: "2026-12-02T10:00:00.000Z",
      updatedAt: "2026-12-02T10:00:00.000Z",
    });
    const { result } = setup();
    act(() => result.current.send(TEXT, PREVIEW, null));
    await waitFor(() => expect(result.current.pending[0].phase).toBe("failed"));
    const { key } = result.current.pending[0];

    act(() => result.current.retry(key));
    await waitFor(() =>
      expect(result.current.pending[0].messageId).toBe("srv2"),
    );
    // The same line, a new key.
    expect(result.current.pending[0].key).toBe(key);
    const [first, second] = keysSent();
    expect(first).toBe(key);
    expect(second).not.toBe(key);
  });

  it("drops a discarded send", async () => {
    messaging.send.mockRejectedValue(
      new AppError("x", ErrorCodes.VALIDATION_ERROR, 400),
    );
    const { result } = setup();
    act(() => result.current.send(TEXT, PREVIEW, null));
    await waitFor(() =>
      expect(result.current.pending[0].phase).toBe("refused"),
    );
    act(() => result.current.discard(result.current.pending[0].key));
    expect(result.current.pending).toHaveLength(0);
  });

  it("sends an official template through Meta's route, to the chat", async () => {
    official.send.mockResolvedValue({ messageId: "srv1", status: "PENDING" });
    const { result } = setup();
    const template = {
      type: "template" as const,
      templateId: "t1",
      variables: {},
    };
    act(() =>
      result.current.send(
        { kind: "template", message: template as never },
        { type: "template", content: {} },
        null,
      ),
    );
    await waitFor(() => expect(official.send).toHaveBeenCalled());
    expect(official.send.mock.calls[0].slice(0, 2)).toEqual([
      "d1",
      { to: { chatId: "c1" }, message: template },
    ]);
  });

  it("sends one at a time, in the order written", async () => {
    const first = deferred<{ messageId: string; status: "PENDING" }>();
    messaging.send
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue({ messageId: "srv2", status: "PENDING" });
    const { result } = setup();
    act(() => {
      result.current.send(TEXT, PREVIEW, null);
      result.current.send(
        { kind: "channel", message: { type: "text", text: "tudo bem?" } },
        { type: "text", content: { text: "tudo bem?" } },
        null,
      );
    });
    await waitFor(() => expect(messaging.send).toHaveBeenCalledTimes(1));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(messaging.send).toHaveBeenCalledTimes(1);

    first.resolve({ messageId: "srv1", status: "PENDING" });
    await waitFor(() => expect(messaging.send).toHaveBeenCalledTimes(2));
    expect(messaging.send.mock.calls[1][1]).toEqual({
      to: { chatId: "c1" },
      message: { type: "text", text: "tudo bem?" },
    });
  });

  it("holds the next send until the read that ends the hold before it is written", async () => {
    const read = deferred<undefined>();
    heads.releaseChatHead.mockReturnValueOnce(read.promise);
    messaging.send.mockResolvedValue({ messageId: "srv1", status: "PENDING" });
    const { result } = setup();
    act(() => {
      result.current.send(TEXT, PREVIEW, null);
      result.current.send(TEXT, PREVIEW, null);
    });
    await waitFor(() => expect(heads.releaseChatHead).toHaveBeenCalledTimes(1));
    expect(heads.holdChatHead).toHaveBeenCalledTimes(1);

    read.resolve(undefined);
    await waitFor(() => expect(heads.holdChatHead).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(messaging.send).toHaveBeenCalledTimes(2));
  });

  it("gives up waiting on a stuck send, lets the next one go, and takes its late answer", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const stuck = deferred<{ messageId: string; status: "PENDING" }>();
    messaging.send
      .mockReturnValueOnce(stuck.promise)
      .mockResolvedValue({ messageId: "srv2", status: "PENDING" });
    const { result } = setup();
    act(() => {
      result.current.send(TEXT, PREVIEW, null);
      result.current.send(TEXT, PREVIEW, null);
    });
    await waitFor(() => expect(messaging.send).toHaveBeenCalledTimes(1));

    // The newest page is not held for the whole wait.
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(heads.releaseChatHead).toHaveBeenCalledTimes(1);

    await act(() => vi.advanceTimersByTimeAsync(11_000));
    await waitFor(() =>
      expect(result.current.pending[0].phase).toBe("unknown"),
    );
    await waitFor(() => expect(messaging.send).toHaveBeenCalledTimes(2));

    stuck.resolve({ messageId: "srv1", status: "PENDING" });
    await waitFor(() =>
      expect(result.current.pending[0]).toMatchObject({
        phase: "accepted",
        messageId: "srv1",
      }),
    );
  });

  it("keeps what is on its way, or failed, while another chat is open", async () => {
    messaging.send.mockRejectedValue(
      new AppError("x", ErrorCodes.VALIDATION_ERROR, 400),
    );
    const { result, rerender } = setup();
    act(() => result.current.send(TEXT, PREVIEW, null));
    await waitFor(() =>
      expect(result.current.pending[0].phase).toBe("refused"),
    );
    const { key } = result.current.pending[0];

    rerender({ chatId: "c2", messages: [] });
    expect(result.current.pending).toHaveLength(0);

    rerender({ chatId: "c1", messages: [] });
    expect(result.current.pending).toMatchObject([{ key, phase: "refused" }]);
  });
});
