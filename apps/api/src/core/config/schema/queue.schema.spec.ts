import { queueSchema } from "./queue.schema";

describe("queueSchema", () => {
  it("does everything by default", () => {
    expect(queueSchema.parse({})).toEqual({
      PROCESS_ROLE: "all",
      QUEUE_CONCURRENCY: {},
    });
  });

  it("reads the concurrency of each queue", () => {
    const { QUEUE_CONCURRENCY } = queueSchema.parse({
      QUEUE_CONCURRENCY: " a=4, b=16,",
    });
    expect(QUEUE_CONCURRENCY).toEqual({ a: 4, b: 16 });
  });

  it.each(["a", "a=", "=4", "a=0", "a=x", "a=1.5"])(
    "refuses %j",
    (QUEUE_CONCURRENCY) => {
      expect(queueSchema.safeParse({ QUEUE_CONCURRENCY }).success).toBe(false);
    },
  );
});
