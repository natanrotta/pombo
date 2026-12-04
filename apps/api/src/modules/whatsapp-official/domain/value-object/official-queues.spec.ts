import { HEALTH_QUEUE, TEMPLATE_FETCH_QUEUE } from "./official-queues";

describe("official queues", () => {
  it.each([
    [TEMPLATE_FETCH_QUEUE.key({ syncId: "s-1", page: 2 }), "s-1-2"],
    [HEALTH_QUEUE.key({ deviceId: "d-1" }), "d-1"],
  ])("the key %s identifies the work", (key, expected) => {
    expect(key).toBe(expected);
    // BullMQ refuses a job id with it.
    expect(key).not.toContain(":");
  });

  it("each one has its own name", () => {
    const names = [TEMPLATE_FETCH_QUEUE, HEALTH_QUEUE].map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("refuse the data of another queue", () => {
    expect(
      TEMPLATE_FETCH_QUEUE.schema.safeParse({ syncId: "s", page: 0.5 }).success,
    ).toBe(false);
    expect(
      TEMPLATE_FETCH_QUEUE.schema.safeParse({ syncId: "s", page: 1 }).success,
    ).toBe(true);
    expect(HEALTH_QUEUE.schema.safeParse({ deviceId: 1 }).success).toBe(false);
  });

  it("the imports of every account together call Meta a few times a second at most", () => {
    expect(TEMPLATE_FETCH_QUEUE.limiter).toEqual({ max: 4, durationMs: 1000 });
  });
});
