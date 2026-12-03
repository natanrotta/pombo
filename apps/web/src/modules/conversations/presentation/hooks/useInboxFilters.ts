import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { DeviceType } from "@pingo/shared-types";
import { useDebounce } from "@/shared/hooks/useDebounce";
import type {
  InboxFilter,
  InboxTab,
} from "@/modules/conversations/domain/entities/Conversation";

const DEVICE_PARAM = "device";
const CHAT_PARAM = "chat";
const SEARCH_DEBOUNCE_MS = 300;

/**
 * What the inbox shows and what is open. The devices and the open chat sit in
 * the URL (`?device=…&chat=…`): the device page links to its conversations,
 * and a chat can be linked to. Ids only: a search is what somebody typed, so
 * it never goes to a URL.
 *
 * @param knownDeviceIds the devices of the account, once known: a device in
 *   the URL that is gone does not filter.
 */
export function useInboxFilters(knownDeviceIds: ReadonlySet<string> | null) {
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<InboxTab>("all");
  const [channel, setChannel] = useState<DeviceType | null>(null);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search.trim(), SEARCH_DEBOUNCE_MS);

  const chosenKey = params.getAll(DEVICE_PARAM).join(",");
  const deviceIds = useMemo(
    () =>
      [...new Set(chosenKey ? chosenKey.split(",") : [])]
        .filter((id) => !knownDeviceIds || knownDeviceIds.has(id))
        .sort(),
    [chosenKey, knownDeviceIds],
  );
  const selectedChatId = params.get(CHAT_PARAM);

  const update = useCallback(
    (change: (next: URLSearchParams) => void, replace = true) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          change(next);
          return next;
        },
        { replace },
      ),
    [setParams],
  );

  // From the URL as it is when the change applies: two quick toggles both
  // count.
  const toggleDevice = useCallback(
    (id: string) =>
      update((next) => {
        const ids = next.getAll(DEVICE_PARAM);
        next.delete(DEVICE_PARAM);
        const kept = ids.filter((other) => other !== id);
        for (const other of kept.length < ids.length ? kept : [...ids, id]) {
          next.append(DEVICE_PARAM, other);
        }
      }),
    [update],
  );
  const clear = useCallback(() => {
    setTab("all");
    setChannel(null);
    setSearch("");
    update((next) => next.delete(DEVICE_PARAM));
  }, [update]);

  // Opening the first chat is a step "back" undoes (on a phone, the list
  // comes back); moving from one chat to another is not. Read through a ref,
  // so the callback (and every line that takes it) does not change with the
  // selection.
  const isOpen = useRef(selectedChatId !== null);
  useEffect(() => {
    isOpen.current = selectedChatId !== null;
  }, [selectedChatId]);
  const openChat = useCallback(
    (chatId: string) =>
      update((next) => next.set(CHAT_PARAM, chatId), isOpen.current),
    [update],
  );
  const closeChat = useCallback(
    () => update((next) => next.delete(CHAT_PARAM)),
    [update],
  );

  const filter = useMemo<InboxFilter>(
    () => ({ tab, channel, deviceIds, search: debouncedSearch }),
    [tab, channel, deviceIds, debouncedSearch],
  );

  return {
    filter,
    search,
    setSearch,
    setTab,
    setChannel,
    toggleDevice,
    clear,
    /** Anything narrower than every chat. */
    isFiltered:
      tab !== "all" ||
      channel !== null ||
      deviceIds.length > 0 ||
      debouncedSearch !== "",
    selectedChatId,
    openChat,
    closeChat,
  };
}
