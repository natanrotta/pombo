import {
  DeadLetter,
  type DeadLetterProps,
} from "@modules/queues/domain/entity/dead-letter.entity";

let sequence = 0;

export function makeDeadLetter(
  overrides: Partial<DeadLetterProps> = {},
): DeadLetter {
  sequence += 1;
  const key = overrides.key ?? `key-${sequence}`;
  return new DeadLetter({
    id: `letter-${String(sequence).padStart(6, "0")}`,
    queue: "spec",
    key,
    data: { id: key },
    errorKind: "Error",
    errorMessage: "Something broke",
    attempts: 3,
    status: "OPEN",
    redriveCount: 0,
    firstFailedAt: new Date("2025-01-01"),
    lastFailedAt: new Date("2025-01-01"),
    redrivenAt: null,
    ...overrides,
  });
}
