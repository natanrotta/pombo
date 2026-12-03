import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MessageStatus } from "@pingo/shared-types";
import { useSentMessages } from "@/modules/messaging";

/** An action shown at once over a message, until the conversation says it. */
export interface QueuedOverlay {
  /** One per intent: only this intent settles it. */
  key: string;
  sentAt: string;
  /** The action the API queued (`202`), once it took it. */
  queuedId: string | null;
  acceptedAt: number | null;
}

/** An intent asked of the API, until it is answered, and then while its
 *  queued action may still fail. */
interface Intent {
  messageId: string;
  sentAt: string;
  queuedId: string | null;
  /** When it stops being followed (set once the API took it). */
  followUntil: number | null;
}

/** An action the API queued and the conversation still does not show is no
 *  longer drawn over the message after this: the conversation is the truth
 *  again (the live event still shows it when it comes). */
export const SETTLE_MS = 120_000;

/** How long a queued action is followed, so that a late failure is still
 *  said. The queue keeps it for `OUTBOX_TTL_HOURS` (24 h by default), which
 *  the web is not told: a few hours cover a number that is away for a while. */
export const FOLLOW_MS = 6 * 60 * 60 * 1000;

/** It left the queue: from here it does not fail any more. */
const LEFT = new Set<MessageStatus>([
  "SERVER_ACK",
  "DELIVERY_ACK",
  "READ",
  "PLAYED",
]);

const without = <K, V>(all: ReadonlyMap<K, V>, key: K): Map<K, V> => {
  const next = new Map(all);
  next.delete(key);
  return next;
};

/**
 * The overlays of one conversation, by message id, for an action the API may
 * queue like a send (a reaction, a delete for everyone).
 *
 * - `start` draws one at once; `accept` says the API queued it; `finish` ends
 *   it (refused, or done at once). Each touches only the intent with its key,
 *   so an earlier intent never undoes a later one.
 * - What was queued is followed (`useSentMessages`) until it leaves the queue,
 *   for `FOLLOW_MS` at most: when the channel did not do it, its overlay (if it
 *   is still the newest) is dropped and `onFailed` is told, however late.
 * - An overlay the conversation does not show yet is dropped after
 *   `SETTLE_MS`; the following goes on.
 * - `hasEarlier` says whether an earlier intent for the same message is still
 *   unanswered or queued: until it is done, the conversation may show it.
 */
export function useQueuedOverlays<T extends QueuedOverlay>(
  deviceId: string,
  onFailed: () => void,
) {
  const [overlays, setOverlays] = useState<ReadonlyMap<string, T>>(
    () => new Map(),
  );
  const [intents, setIntents] = useState<ReadonlyMap<string, Intent>>(
    () => new Map(),
  );
  const failed = useRef(onFailed);
  useEffect(() => {
    failed.current = onFailed;
  }, [onFailed]);

  /** The overlay of a message, only for the intent with this key. */
  const settle = useCallback(
    (messageId: string, key: string, changes: Partial<T> | null) =>
      setOverlays((all) => {
        const one = all.get(messageId);
        if (one?.key !== key) return all;
        if (changes === null) return without(all, messageId);
        return new Map(all).set(messageId, { ...one, ...changes });
      }),
    [],
  );

  const start = useCallback((messageId: string, overlay: T) => {
    setOverlays((all) => new Map(all).set(messageId, overlay));
    setIntents((all) =>
      new Map(all).set(overlay.key, {
        messageId,
        sentAt: overlay.sentAt,
        queuedId: null,
        followUntil: null,
      }),
    );
  }, []);

  const accept = useCallback(
    (messageId: string, key: string, queuedId: string) => {
      const acceptedAt = Date.now();
      settle(messageId, key, { queuedId, acceptedAt } as Partial<T>);
      setIntents((all) => {
        const one = all.get(key);
        return one
          ? new Map(all).set(key, {
              ...one,
              queuedId,
              followUntil: acceptedAt + FOLLOW_MS,
            })
          : all;
      });
    },
    [settle],
  );

  const finish = useCallback(
    (messageId: string, key: string) => {
      settle(messageId, key, null);
      setIntents((all) => (all.has(key) ? without(all, key) : all));
    },
    [settle],
  );

  const hasEarlier = useCallback(
    (messageId: string, key: string) =>
      [...intents].some(
        ([other, one]) => other !== key && one.messageId === messageId,
      ),
    [intents],
  );

  const followed = useMemo(
    () =>
      [...intents.values()].flatMap((one) =>
        one.queuedId ? [{ messageId: one.queuedId, sentAt: one.sentAt }] : [],
      ),
    [intents],
  );
  const sent = useSentMessages(deviceId, followed);
  useEffect(() => {
    for (const [key, one] of intents) {
      const status = one.queuedId ? sent.get(one.queuedId)?.status : undefined;
      if (status === "FAILED") {
        finish(one.messageId, key);
        failed.current();
      } else if (status && LEFT.has(status)) {
        setIntents((all) => (all.has(key) ? without(all, key) : all));
      }
    }
  }, [intents, sent, finish]);

  // Taken and never shown: no longer drawn, still followed.
  useEffect(() => {
    const timers = [...overlays].flatMap(([messageId, one]) =>
      one.acceptedAt === null
        ? []
        : [
            setTimeout(
              () => settle(messageId, one.key, null),
              Math.max(0, one.acceptedAt + SETTLE_MS - Date.now()),
            ),
          ],
    );
    return () => timers.forEach(clearTimeout);
  }, [overlays, settle]);

  // Followed long enough: a failure later than this is not said.
  useEffect(() => {
    const timers = [...intents].flatMap(([key, one]) =>
      one.followUntil === null
        ? []
        : [
            setTimeout(
              () =>
                setIntents((all) => (all.has(key) ? without(all, key) : all)),
              Math.max(0, one.followUntil - Date.now()),
            ),
          ],
    );
    return () => timers.forEach(clearTimeout);
  }, [intents]);

  return { overlays, start, accept, finish, hasEarlier };
}
