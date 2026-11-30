import { makeDeadLetter } from "@modules/queues/test/dead-letter.factory";

describe("DeadLetter", () => {
  it("points to the work that failed", () => {
    const lastFailedAt = new Date("2025-01-02");
    const letter = makeDeadLetter({
      id: "1",
      queue: "webhook-delivery",
      key: "device-onReceive",
      data: { deviceId: "device", hook: "onReceive" },
      lastFailedAt,
    });
    expect(letter.id).toBe("1");
    expect(letter.queue).toBe("webhook-delivery");
    expect(letter.key).toBe("device-onReceive");
    expect(letter.data).toEqual({ deviceId: "device", hook: "onReceive" });
    expect(letter.lastFailedAt).toBe(lastFailedAt);
  });

  it("serializes a copy, with everything an operator needs", () => {
    const letter = makeDeadLetter({ id: "1", key: "k" });
    const json = letter.toJSON();
    expect(json).toEqual({
      id: "1",
      queue: "spec",
      key: "k",
      data: { id: "k" },
      errorKind: "Error",
      errorMessage: "Something broke",
      attempts: 3,
      status: "OPEN",
      redriveCount: 0,
      firstFailedAt: new Date("2025-01-01"),
      lastFailedAt: new Date("2025-01-01"),
      redrivenAt: null,
    });
    json.queue = "changed";
    expect(letter.queue).toBe("spec");
  });
});
