import { MESSAGE_STATUSES, type MessageStatus } from "@pingo/shared-types";
import {
  ReviewMessageUseCase,
  type ReviewAction,
} from "./review-message.use-case";
import { REJECTED_REASON } from "@modules/messaging/domain/entity/outbox-message.entity";
import { InMemoryOutboxRepository } from "@modules/messaging/test/in-memory-outbox.repository";
import { mockAppConfig, mockLoggerProvider } from "@test/mocks";
import { ErrorCodes } from "@shared/error/error-codes";

describe("ReviewMessageUseCase", () => {
  let outbox: InMemoryOutboxRepository;
  let sut: ReviewMessageUseCase;
  const logger = mockLoggerProvider();

  const seed = (status: MessageStatus, failureReason: string | null = null) =>
    outbox.seed({ deviceId: "d1", status, failureReason }).id;
  const review = (messageId: string, action: ReviewAction, accountId = "a") =>
    sut.execute({ accountId, userId: "u", messageId, action });

  beforeEach(() => {
    vi.clearAllMocks();
    outbox = new InMemoryOutboxRepository();
    outbox.accountOf.set("d1", "a");
    sut = new ReviewMessageUseCase(
      outbox,
      mockAppConfig({ OUTBOX_TTL_HOURS: 1 }),
      logger,
    );
  });

  it("approving queues it with a fresh deadline, and leaves a trail", async () => {
    const id = seed("HELD");
    const before = Date.now();

    expect((await review(id, "approve")).status).toBe("PENDING");

    expect(outbox.all()[0]!.expiresAt.getTime()).toBeGreaterThanOrEqual(
      before + 3_600_000,
    );
    expect(logger.info.mock.calls[0]![0]).toEqual({
      accountId: "a",
      userId: "u",
      messageId: id,
      action: "approve",
    });
  });

  it("rejecting is final", async () => {
    const id = seed("HELD");
    expect(await review(id, "reject")).toMatchObject({
      status: "FAILED",
      failureReason: REJECTED_REASON,
    });
    for (const action of ["approve", "resend"] as const) {
      await expect(review(id, action)).rejects.toMatchObject({
        code: ErrorCodes.MESSAGE_STATE_CONFLICT,
      });
    }
  });

  it("sends an uncertain or failed message again, without the old reason", async () => {
    for (const status of ["UNCERTAIN", "FAILED"] as const) {
      expect(
        await review(seed(status, "no_confirmation"), "resend"),
      ).toMatchObject({ status: "PENDING", failureReason: null });
    }
  });

  it.each<[ReviewAction, MessageStatus[]]>([
    ["approve", ["HELD"]],
    ["reject", ["HELD"]],
    ["resend", ["UNCERTAIN", "FAILED"]],
  ])("%s applies only to %j", async (action, allowed) => {
    for (const status of MESSAGE_STATUSES) {
      if (allowed.includes(status)) continue;
      const id = seed(status);
      await expect(review(id, action)).rejects.toMatchObject({
        code: ErrorCodes.MESSAGE_STATE_CONFLICT,
      });
      expect(outbox.all().find((row) => row.id === id)!.status).toBe(status);
    }
  });

  it("loses to a receipt that arrives in between", async () => {
    const id = seed("UNCERTAIN");
    const transition = outbox.transition.bind(outbox);
    vi.spyOn(outbox, "transition").mockImplementation((...args) => {
      outbox.patch(id, { status: "DELIVERY_ACK" });
      return transition(...args);
    });

    await expect(review(id, "resend")).rejects.toMatchObject({
      code: ErrorCodes.MESSAGE_STATE_CONFLICT,
    });
    expect(outbox.all()[0]!.status).toBe("DELIVERY_ACK");
  });

  it("never touches another account's message", async () => {
    const id = seed("HELD");
    await expect(review(id, "approve", "b")).rejects.toMatchObject({
      code: ErrorCodes.MESSAGE_NOT_FOUND,
    });
    expect(outbox.all()[0]!.status).toBe("HELD");
  });
});
