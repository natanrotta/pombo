/** Little enough to delete in a moment: a long delete holds back who writes. */
const BATCH = 2000;

/** Deletes everything that `deleteMany` finds, a little at a time. */
export async function deleteInBatches(
  deleteMany: (limit: number) => Promise<{ count: number }>,
): Promise<number> {
  let total = 0;
  for (;;) {
    const { count } = await deleteMany(BATCH);
    total += count;
    if (count < BATCH) return total;
  }
}
