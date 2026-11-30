import { deleteInBatches } from "./delete-in-batches";

describe("deleteInBatches", () => {
  it("goes on until a batch is not full", async () => {
    let rows = 4500;
    const deleteMany = vi.fn(async (limit: number) => {
      const count = Math.min(rows, limit);
      rows -= count;
      return { count };
    });
    expect(await deleteInBatches(deleteMany)).toBe(4500);
    expect(rows).toBe(0);
    expect(deleteMany).toHaveBeenCalledTimes(3);
  });

  it("does not hide a failure", async () => {
    const error = new Error("database");
    await expect(deleteInBatches(() => Promise.reject(error))).rejects.toBe(
      error,
    );
  });
});
