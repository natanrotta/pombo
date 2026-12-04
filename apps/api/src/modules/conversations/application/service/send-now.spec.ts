import { ErrorCodes } from "@shared/error/error-codes";
import {
  FailedSendError,
  replaySend,
  type SavedSend,
  type SendFailure,
  sendNow,
} from "./send-now";

const saved = (overrides: Partial<SavedSend> = {}): SavedSend => ({
  id: "message-1",
  chatId: "chat-1",
  requestHash: "hash-1",
  status: "SERVER_ACK",
  error: null,
  ...overrides,
});

const refusal = {
  reason: "recipient_unavailable",
  code: 131026,
  details: null,
  action: null,
} as const;

describe("FailedSendError", () => {
  const details = { messageId: "message-1", chatId: "chat-1" };

  it("is 422 when Meta refused it, and names the message", () => {
    const error = new FailedSendError({ ...details, error: refusal });
    expect(error).toMatchObject({
      statusCode: 422,
      code: ErrorCodes.META_REQUEST_FAILED,
      details: { ...details, error: refusal },
    });
  });

  it("is 503 when nobody knows what Meta did", () => {
    const error = new FailedSendError({
      ...details,
      error: { ...refusal, reason: "meta_unavailable", code: null },
    });
    expect(error).toMatchObject({
      statusCode: 503,
      code: ErrorCodes.META_UNAVAILABLE,
      details,
    });
  });

  it("a refusal without a code is still a refusal", () => {
    const error = new FailedSendError(
      { ...details, error: { ...refusal, code: null } },
      true,
    );
    expect(error.statusCode).toBe(422);
  });
});

describe("replaySend", () => {
  it("answers with the send as it is now", () => {
    const send = saved({ status: "READ" });
    expect(replaySend(send, "hash-1")).toBe(send);
  });

  it("one still being sent is returned as PENDING", () => {
    const send = saved({ status: "PENDING" });
    expect(replaySend(send, "hash-1")).toBe(send);
  });

  it("is a conflict when the key was used for something else", () => {
    expect(() => replaySend(saved(), "hash-2")).toThrow(
      expect.objectContaining({
        statusCode: 409,
        code: ErrorCodes.IDEMPOTENCY_KEY_CONFLICT,
      }),
    );
    // Also for one that failed: the conflict comes first.
    expect(() =>
      replaySend(saved({ status: "FAILED", error: refusal }), "hash-2"),
    ).toThrow(
      expect.objectContaining({ code: ErrorCodes.IDEMPOTENCY_KEY_CONFLICT }),
    );
  });

  it("one that failed raises its failure again", () => {
    expect(() =>
      replaySend(saved({ status: "FAILED", error: refusal }), "hash-1"),
    ).toThrow(
      expect.objectContaining({
        statusCode: 422,
        details: { messageId: "message-1", chatId: "chat-1", error: refusal },
      }),
    );
  });
});

describe("sendNow", () => {
  const steps = (failure: SendFailure | null = null) => ({
    call: vi.fn<() => Promise<string>>().mockResolvedValue("wamid.1"),
    complete: vi.fn<(sent: string) => Promise<void>>().mockResolvedValue(),
    fail: vi.fn<(failure: unknown) => Promise<void>>().mockResolvedValue(),
    failureOf: vi.fn<(error: unknown) => SendFailure | null>(() => failure),
  });
  const message = { id: "message-1", chatId: "chat-1" };

  it("asks once, and saves what was answered", async () => {
    const work = steps();
    await sendNow(message, work);
    expect(work.call).toHaveBeenCalledOnce();
    expect(work.complete).toHaveBeenCalledExactlyOnceWith("wamid.1");
    expect(work.fail).not.toHaveBeenCalled();
  });

  it("a refusal fails the message, and raises 422 with its error", async () => {
    const failure = {
      code: 131026,
      reason: "recipient_unavailable",
      details: "x",
      refused: true,
    } as const;
    const work = steps(failure);
    work.call.mockRejectedValue(new Error("refused"));
    await expect(sendNow(message, work)).rejects.toMatchObject({
      statusCode: 422,
      code: ErrorCodes.META_REQUEST_FAILED,
      details: {
        messageId: "message-1",
        chatId: "chat-1",
        error: { reason: "recipient_unavailable", code: 131026, details: "x" },
      },
    });
    expect(work.fail).toHaveBeenCalledExactlyOnceWith(failure);
    expect(work.call).toHaveBeenCalledOnce();
    expect(work.complete).not.toHaveBeenCalled();
  });

  it("no answer fails it too, and raises 503", async () => {
    const work = steps({
      code: null,
      reason: "meta_unavailable",
      details: null,
      refused: false,
    });
    work.call.mockRejectedValue(new Error("timeout"));
    await expect(sendNow(message, work)).rejects.toBeInstanceOf(
      FailedSendError,
    );
    await expect(sendNow(message, work)).rejects.toMatchObject({
      statusCode: 503,
    });
  });

  it("a refusal with no code is 422, as the channel says", async () => {
    const work = steps({
      code: null,
      reason: "unreadable",
      details: null,
      refused: true,
    });
    work.call.mockRejectedValue(new Error("nobody"));
    await expect(sendNow(message, work)).rejects.toMatchObject({
      statusCode: 422,
    });
  });

  it("an error that is not Meta's fails it as unknown, and is raised as it is", async () => {
    const work = steps(null);
    const fault = new TypeError("boom");
    work.call.mockRejectedValue(fault);
    await expect(sendNow(message, work)).rejects.toBe(fault);
    expect(work.fail).toHaveBeenCalledExactlyOnceWith({
      code: null,
      reason: "unknown_error",
      details: null,
    });
  });

  it("what Meta took is never failed because saving it failed", async () => {
    const work = steps();
    work.complete.mockRejectedValue(new Error("no database"));
    await expect(sendNow(message, work)).rejects.toThrow("no database");
    expect(work.fail).not.toHaveBeenCalled();
    expect(work.failureOf).not.toHaveBeenCalled();
  });
});
