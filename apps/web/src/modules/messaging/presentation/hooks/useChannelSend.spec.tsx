import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ErrorCodes } from "@pingo/shared-types";
import { AppError } from "@/core/errors/AppError";
import type {
  MessageStatus,
  SentMessage,
} from "@/modules/messaging/domain/entities/Message";

const { messaging, official } = vi.hoisted(() => ({
  messaging: { send: vi.fn(), getSent: vi.fn() },
  official: { send: vi.fn() },
}));
vi.mock("@/core/di/repositories", () => ({
  repositories: { messaging, official },
}));

const { pollInterval, useChannelSend, useSentMessages } =
  await import("./useChannelSend");

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const sentAs = (status: MessageStatus, messageId = "m1"): SentMessage => ({
  messageId,
  storedMessageId: messageId,
  chatId: "c1",
  status,
  failureReason: status === "FAILED" ? "not_on_whatsapp" : null,
  error: null,
  createdAt: "2026-12-02T10:00:00.000Z",
  updatedAt: "2026-12-02T10:00:00.000Z",
});

beforeEach(() => {
  vi.resetAllMocks();
});

describe("useChannelSend", () => {
  it("sends any channel's message with its key", async () => {
    messaging.send.mockResolvedValue({ messageId: "m1", status: "PENDING" });
    const { result } = renderHook(() => useChannelSend(), { wrapper });
    const input = {
      to: { phone: "5548999999999" },
      message: { type: "text" as const, text: "oi" },
    };

    await act(() =>
      result.current.mutateAsync({
        deviceId: "d1",
        input,
        idempotencyKey: "k",
      }),
    );

    expect(messaging.send).toHaveBeenCalledWith("d1", input, "k");
    expect(official.send).not.toHaveBeenCalled();
  });

  it("sends a template through Meta's route", async () => {
    official.send.mockResolvedValue({
      messageId: "m1",
      chatId: "c1",
      status: "PENDING",
    });
    const { result } = renderHook(() => useChannelSend(), { wrapper });
    const template = {
      to: { phone: "5548999999999" },
      message: { type: "template" as const, templateId: "t1", variables: {} },
    };

    await act(() =>
      result.current.mutateAsync({
        deviceId: "d1",
        template,
        idempotencyKey: "k",
      }),
    );

    expect(official.send).toHaveBeenCalledWith("d1", template, "k");
    expect(messaging.send).not.toHaveBeenCalled();
  });

  it("rejects with the refusal, which the Sandbox words itself", async () => {
    const refusal = new AppError(
      "Fora da janela",
      ErrorCodes.WINDOW_CLOSED,
      422,
    );
    messaging.send.mockRejectedValue(refusal);
    const { result } = renderHook(() => useChannelSend(), { wrapper });

    await act(async () => {
      await expect(
        result.current.mutateAsync({
          deviceId: "d1",
          input: {
            to: { phone: "5548999999999" },
            message: { type: "heart" },
          },
          idempotencyKey: "k",
        }),
      ).rejects.toBe(refusal);
    });
    // A refusal is an answer: no second try.
    expect(messaging.send).toHaveBeenCalledTimes(1);
  });
});

const followed = (messageId: string) => ({
  messageId,
  sentAt: new Date().toISOString(),
});

describe("how often a send is asked again", () => {
  const SECOND = 1_000;
  const MINUTE = 60 * SECOND;
  const queryAt = (status?: MessageStatus, error: Error | null = null) => ({
    state: {
      data: status ? sentAs(status) : undefined,
      error,
      status: error ? "error" : status ? "success" : "pending",
    },
  });
  const ask = (
    status: MessageStatus | undefined,
    ageMs: number,
    error: Error | null = null,
  ) => pollInterval(queryAt(status, error) as never, ageMs);

  it("backs off with the age of the send", () => {
    expect(ask(undefined, 0)).toBe(2 * SECOND);
    expect(ask("PENDING", 29 * SECOND)).toBe(2 * SECOND);
    expect(ask("SERVER_ACK", 30 * SECOND)).toBe(5 * SECOND);
    expect(ask("SERVER_ACK", 2 * MINUTE - 1)).toBe(5 * SECOND);
    expect(ask("SERVER_ACK", 2 * MINUTE)).toBe(10 * SECOND);
    expect(ask("DELIVERY_ACK", 2 * MINUTE + SECOND)).toBe(10 * SECOND);
  });

  it("stops at a final status, and at delivered after three minutes", () => {
    for (const status of ["READ", "PLAYED", "FAILED"] as const) {
      expect(ask(status, 0)).toBe(false);
    }
    expect(ask("DELIVERY_ACK", 3 * MINUTE - 1)).toBe(10 * SECOND);
    expect(ask("DELIVERY_ACK", 3 * MINUTE)).toBe(false);
    // Only delivered: a send still waiting goes on being asked.
    expect(ask("SERVER_ACK", 10 * MINUTE)).toBe(10 * SECOND);
  });

  it("asks slowly about an UNCERTAIN send, and again 10 s after an error", () => {
    expect(ask("UNCERTAIN", 0)).toBe(20 * SECOND);
    expect(ask("UNCERTAIN", 10 * MINUTE)).toBe(20 * SECOND);
    expect(ask(undefined, 0, new AppError("x", "NETWORK_ERROR", 0))).toBe(
      10 * SECOND,
    );
    expect(
      ask(undefined, 0, new AppError("x", ErrorCodes.MESSAGE_NOT_FOUND, 404)),
    ).toBe(false);
  });
});

describe("useSentMessages", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const nextMacrotask = () =>
    new Promise<void>((resolve) => setTimeout(resolve, 0));
  const advance = (ms: number) =>
    act(async () => {
      vi.advanceTimersByTime(ms);
      await nextMacrotask();
      await nextMacrotask();
    });

  it("follows a send from the queue to read, then stops", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    messaging.getSent
      .mockResolvedValueOnce(sentAs("PENDING"))
      .mockResolvedValueOnce(sentAs("SERVER_ACK"))
      .mockResolvedValueOnce(sentAs("DELIVERY_ACK"))
      .mockResolvedValue(sentAs("READ"));
    const sends = [followed("m1")];
    const { result } = renderHook(() => useSentMessages("d1", sends), {
      wrapper,
    });

    await advance(0);
    expect(result.current.get("m1")?.status).toBe("PENDING");
    for (const status of ["SERVER_ACK", "DELIVERY_ACK", "READ"]) {
      await advance(2_000);
      expect(result.current.get("m1")?.status).toBe(status);
    }
    await advance(20_000);
    expect(messaging.getSent).toHaveBeenCalledTimes(4);
    expect(messaging.getSent).toHaveBeenCalledWith(
      "d1",
      "m1",
      expect.any(AbortSignal),
    );
  });

  it("stops at a failure, and when the message is gone", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    messaging.getSent.mockImplementation((_device: string, id: string) =>
      id === "m1"
        ? Promise.resolve(sentAs("FAILED"))
        : Promise.reject(
            new AppError("gone", ErrorCodes.MESSAGE_NOT_FOUND, 404),
          ),
    );
    const sends = [followed("m1"), followed("m2")];
    const { result } = renderHook(() => useSentMessages("d1", sends), {
      wrapper,
    });

    await advance(0);
    expect(result.current.get("m1")?.failureReason).toBe("not_on_whatsapp");
    await advance(30_000);
    expect(messaging.getSent).toHaveBeenCalledTimes(2);
  });

  it("stops asking about a send that leaves the preview", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    messaging.getSent.mockImplementation((_device: string, id: string) =>
      Promise.resolve(sentAs("SERVER_ACK", id)),
    );
    const sends = [followed("m1"), followed("m2")];
    const { rerender } = renderHook(({ list }) => useSentMessages("d1", list), {
      wrapper,
      initialProps: { list: sends },
    });
    await advance(0);
    rerender({ list: sends.slice(1) });
    messaging.getSent.mockClear();

    await advance(2_000);
    expect(messaging.getSent.mock.calls.map(([, id]) => id)).toEqual(["m2"]);
  });

  it("asks nothing while a rate limit counts down", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    messaging.getSent.mockResolvedValue(sentAs("SERVER_ACK"));
    const sends = [followed("m1")];
    const { rerender } = renderHook(
      ({ isPaused }) => useSentMessages("d1", sends, isPaused),
      { wrapper, initialProps: { isPaused: false } },
    );
    await advance(0);
    expect(messaging.getSent).toHaveBeenCalledTimes(1);

    rerender({ isPaused: true });
    await advance(10_000);
    expect(messaging.getSent).toHaveBeenCalledTimes(1);

    rerender({ isPaused: false });
    await advance(0);
    expect(messaging.getSent).toHaveBeenCalledTimes(2);
  });
});
