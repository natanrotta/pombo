import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";

const { messaging, notify, heads } = vi.hoisted(() => ({
  messaging: { resend: vi.fn() },
  notify: { showError: vi.fn(), showSuccess: vi.fn() },
  heads: { holdChatHead: vi.fn(), releaseChatHead: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({ repositories: { messaging } }));
vi.mock("@/shared/hooks/useNotify", () => ({ useNotify: () => notify }));
vi.mock(
  "@/modules/conversations/presentation/hooks/chatHeadReads",
  () => heads,
);

const { useMessageResend } = await import("./useMessageResend");

const CHAT = { id: "c1", deviceId: "d1" };
const ACK = { messageId: "m2", status: "SERVER_ACK", chatId: "c1" };

function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useMessageResend(CHAT), { wrapper });
}

const keysAsked = () =>
  messaging.resend.mock.calls.map((call) => call[2] as string);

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

describe("useMessageResend", () => {
  it("asks the resend of that message with a new key, and reads the chat once it is answered", async () => {
    messaging.resend.mockResolvedValue(ACK);
    const { result } = setup();
    expect(result.current.canResend("m1")).toBe(true);

    act(() => result.current.resend("m1"));
    expect(result.current.canResend("m1")).toBe(false);

    await waitFor(() =>
      expect(heads.releaseChatHead).toHaveBeenCalledWith(
        expect.anything(),
        "d1",
        "c1",
      ),
    );
    expect(messaging.resend).toHaveBeenCalledWith(
      "d1",
      "m1",
      expect.any(String),
    );
    expect(keysAsked()[0]).not.toBe("m1");
    expect(heads.holdChatHead).toHaveBeenCalledWith(expect.anything(), "c1");
    // Sent again: the failed message offers no second resend.
    expect(result.current.canResend("m1")).toBe(false);
    expect(notify.showError).not.toHaveBeenCalled();
  });

  it("a second click while it is asked does not send it twice", async () => {
    const answer = deferred<typeof ACK>();
    messaging.resend.mockReturnValue(answer.promise);
    const { result } = setup();

    act(() => {
      result.current.resend("m1");
      result.current.resend("m1");
    });
    await waitFor(() => expect(messaging.resend).toHaveBeenCalledTimes(1));
    answer.resolve(ACK);
    await waitFor(() => expect(heads.releaseChatHead).toHaveBeenCalled());
    expect(messaging.resend).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["refused", ErrorCodes.META_REQUEST_FAILED, 422],
    ["did not answer", ErrorCodes.META_UNAVAILABLE, 503],
  ])(
    "when Meta %s again, the new failed message of the chat says it: no toast",
    async (_what, code, status) => {
      messaging.resend.mockRejectedValue(
        new AppError("x", code, status, {
          messageId: "m2",
          chatId: "c1",
          error: {
            reason: "unknown_error",
            code: 1,
            details: null,
            action: null,
          },
        }),
      );
      const { result } = setup();

      act(() => result.current.resend("m1"));
      await waitFor(() => expect(heads.releaseChatHead).toHaveBeenCalled());
      // The answer is final for that key.
      expect(messaging.resend).toHaveBeenCalledTimes(1);
      expect(notify.showError).not.toHaveBeenCalled();
      // The old one was sent again: the new one offers the next resend.
      expect(result.current.canResend("m1")).toBe(false);
      expect(result.current.canResend("m2")).toBe(true);
    },
  );

  it("says that a message cannot be sent again, and offers it again", async () => {
    messaging.resend.mockRejectedValue(
      new AppError("x", ErrorCodes.MESSAGE_NOT_RESENDABLE, 409),
    );
    const { result } = setup();

    act(() => result.current.resend("m1"));
    await waitFor(() =>
      expect(notify.showError).toHaveBeenCalledWith(
        null,
        "Esta mensagem não pode ser enviada de novo.",
      ),
    );
    expect(result.current.canResend("m1")).toBe(true);
  });

  it("says another refusal with its own message", async () => {
    const refusal = new AppError("Muitos envios.", ErrorCodes.RATE_LIMIT, 429);
    messaging.resend.mockRejectedValue(refusal);
    const { result } = setup();

    act(() => result.current.resend("m1"));
    await waitFor(() =>
      expect(notify.showError).toHaveBeenCalledWith(
        refusal,
        "Não foi possível enviar de novo.",
      ),
    );
  });

  it("with no answer, asks again with the same key, now and at the next click: it never goes out twice", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    messaging.resend.mockRejectedValue(new AppError("x", "NETWORK_ERROR", 0));
    const { result } = setup();

    act(() => result.current.resend("m1"));
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    await waitFor(() => expect(notify.showError).toHaveBeenCalled());
    expect(notify.showError).toHaveBeenCalledWith(
      null,
      "O servidor não respondeu. Tente de novo: a ação não se repete.",
    );
    expect(messaging.resend).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(result.current.canResend("m1")).toBe(true));

    messaging.resend.mockResolvedValue(ACK);
    act(() => result.current.resend("m1"));
    await waitFor(() => expect(messaging.resend).toHaveBeenCalledTimes(3));
    expect(new Set(keysAsked()).size).toBe(1);

    // Answered: the next intent has a key of its own.
    await waitFor(() => expect(heads.releaseChatHead).toHaveBeenCalledTimes(2));
  });
});
