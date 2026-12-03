import { useRef } from "react";
import { useLiveEvents } from "@/shared/hooks/useLiveEvents";

/** A short "pop", made for Pingo (`public/sounds`). */
export const INCOMING_SOUND_URL = "/sounds/pop.wav";
/** Enough to know a message heard again; the oldest are forgotten. */
const REMEMBERED = 500;

/**
 * A "pop" for each message that comes in while the tab is hidden: the
 * attendant is elsewhere and the dot cannot be seen. Never for what goes out,
 * never while the inbox is on screen, once per message. A browser that blocks
 * the sound (no click on the page yet) keeps quiet: nothing is shown.
 */
export function useIncomingMessageSound(): void {
  const audio = useRef<HTMLAudioElement | null>(null);
  const heard = useRef(new Set<string>());

  useLiveEvents({
    onEvent: (event) => {
      if (
        event.type !== "message.created" ||
        event.direction !== "inbound" ||
        event.messageId === null
      ) {
        return;
      }
      const seen = heard.current;
      if (seen.has(event.messageId)) return;
      seen.add(event.messageId);
      if (seen.size > REMEMBERED) {
        seen.delete(seen.values().next().value as string);
      }
      if (document.visibilityState !== "hidden") return;
      try {
        audio.current ??= new Audio(INCOMING_SOUND_URL);
        audio.current.currentTime = 0;
        void audio.current.play()?.catch(() => undefined);
      } catch {
        // No audio in this browser: the pop is a courtesy.
      }
    },
  });
}
