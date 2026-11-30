import { GetQueueSummaryUseCase } from "./get-queue-summary.use-case";
import { InMemoryOutboxRepository } from "@modules/messaging/test/in-memory-outbox.repository";

describe("GetQueueSummaryUseCase", () => {
  it("counts only this account's messages", async () => {
    const outbox = new InMemoryOutboxRepository();
    outbox.accountOf.set("d1", "a").set("d2", "b");
    for (const status of ["PENDING", "SENDING", "HELD", "READ"] as const) {
      outbox.seed({ deviceId: "d1", status });
      outbox.seed({ deviceId: "d2", status });
    }
    expect(await new GetQueueSummaryUseCase(outbox).execute("a")).toEqual({
      pending: 2,
      held: 1,
    });
  });
});
