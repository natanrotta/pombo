/**
 * Test data factories — timestamp-suffixed so specs sharing the single
 * seeded account (see `patterns/e2e.md` § Database CRUD) never collide on a
 * unique constraint. Add a new factory here when a module ships its first
 * spec that needs one; never inline ad-hoc names in a spec that ≥2 tests
 * need (see `E-M1`).
 */

let sequence = 0;

/** `${prefix} ${timestamp}-${suffix}` — the generic unique-label helper. The
 *  suffix keeps two names built in the same millisecond (same test, or two
 *  workers) apart. */
export function uniqueName(prefix: string): string {
  sequence += 1;
  const suffix = `${sequence}${Math.random().toString(36).slice(2, 6)}`;
  return `${prefix} ${Date.now()}-${suffix}`;
}

export interface UniqueDeviceInput {
  name: string;
}

/** Device names are unique per account (`DEVICE_NAME_TAKEN`) — always
 *  timestamp them rather than reusing a fixed name across specs. */
export function createUniqueDevice(): UniqueDeviceInput {
  return { name: uniqueName("E2E Device") };
}

/** A `GET /devices` item, for the specs that need a state the e2e backend
 *  cannot reach (it never connects to WhatsApp). */
export function createMockDevice<T extends { id: string; name: string }>(
  overrides: T,
) {
  return {
    identifier: null,
    status: "DISCONNECTED",
    statusReason: null,
    statusCode: null,
    statusChangedAt: null,
    resumeAt: null,
    phoneLastSeenAt: null,
    outreachPausedUntil: null,
    requireApproval: false,
    hasReceiveSecret: false,
    hasWaitingSecret: false,
    waiting: { maxChats: 10, maxWaitMinutes: 15, messagesPerChat: 15 },
    webhooks: {
      onConnect: null,
      onDisconnect: null,
      onReceive: null,
      onMessageStatus: null,
      onSend: null,
      onAlert: null,
      onWaiting: null,
    },
    lastConnectedAt: null,
    createdAt: "2026-02-01T12:00:00.000Z",
    updatedAt: "2026-02-01T12:00:00.000Z",
    ...overrides,
  };
}
