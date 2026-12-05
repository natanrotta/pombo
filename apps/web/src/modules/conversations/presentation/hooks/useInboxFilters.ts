import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { INBOX_TABS, type DeviceType } from "@pingo/shared-types";
import { useDebounce } from "@/shared/hooks/useDebounce";
import type {
  InboxFilter,
  InboxTab,
} from "@/modules/conversations/domain/entities/Conversation";
import {
  type InboxPeriod,
  isInboxPeriod,
  rangeOf,
} from "@/modules/conversations/presentation/utils/inboxPeriod";
import { dayOf, parseDay } from "@/shared/utils/dayRange";

const DEVICE_PARAM = "device";
const CHAT_PARAM = "chat";
const TAB_PARAM = "tab";
const PERIOD_PARAM = "period";
const FROM_PARAM = "from";
const TO_PARAM = "to";
const SEARCH_DEBOUNCE_MS = 300;

const isInboxTab = (value: string | null): value is InboxTab =>
  (INBOX_TABS as readonly (string | null)[]).includes(value);

/**
 * What the inbox shows and what is open. The tab, the period (`?period=today`,
 * or `custom` with `from`/`to` days), the devices and the open chat sit in the
 * URL (`?tab=…&device=…&chat=…`): the device page links to its conversations,
 * and a list or a chat can be linked to. Never a search: it is what somebody
 * typed, so it never goes to a URL.
 *
 * @param knownDeviceIds the devices of the account, once known: a device in
 *   the URL that is gone does not filter.
 */
export function useInboxFilters(knownDeviceIds: ReadonlySet<string> | null) {
  const [params, setParams] = useSearchParams();
  const tabParam = params.get(TAB_PARAM);
  const tab: InboxTab = isInboxTab(tabParam) ? tabParam : "all";
  const periodParam = params.get(PERIOD_PARAM);
  const period: InboxPeriod | null = isInboxPeriod(periodParam)
    ? periodParam
    : null;
  const fromDay = period === "custom" ? parseDay(params.get(FROM_PARAM)) : null;
  const toDay = period === "custom" ? parseDay(params.get(TO_PARAM)) : null;
  // "Today" moves on with the day: the range is computed again past midnight.
  const today = dayOf(new Date());
  const range = useMemo(
    () => rangeOf(period, fromDay, toDay, new Date(`${today}T12:00:00`)),
    [period, fromDay, toDay, today],
  );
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
  const setTab = useCallback(
    (value: InboxTab) =>
      update((next) =>
        value === "all" ? next.delete(TAB_PARAM) : next.set(TAB_PARAM, value),
      ),
    [update],
  );
  /** A preset, `custom` (its days come with `setDays`), or `null`: any date. */
  const setPeriod = useCallback(
    (value: InboxPeriod | null) =>
      update((next) => {
        next.delete(FROM_PARAM);
        next.delete(TO_PARAM);
        if (value === null) next.delete(PERIOD_PARAM);
        else next.set(PERIOD_PARAM, value);
      }),
    [update],
  );
  /** The days of the custom period (`YYYY-MM-DD`); an empty one is open. */
  const setDays = useCallback(
    (from: string, to: string) =>
      update((next) => {
        next.set(PERIOD_PARAM, "custom");
        for (const [key, day] of [
          [FROM_PARAM, parseDay(from)],
          [TO_PARAM, parseDay(to)],
        ] as const) {
          if (day) next.set(key, day);
          else next.delete(key);
        }
      }),
    [update],
  );
  const clear = useCallback(() => {
    setChannel(null);
    setSearch("");
    update((next) => {
      for (const key of [
        DEVICE_PARAM,
        TAB_PARAM,
        PERIOD_PARAM,
        FROM_PARAM,
        TO_PARAM,
      ]) {
        next.delete(key);
      }
    });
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
    () => ({
      tab,
      channel,
      deviceIds,
      search: debouncedSearch,
      from: range.from,
      to: range.to,
    }),
    [tab, channel, deviceIds, debouncedSearch, range],
  );

  return {
    filter,
    search,
    setSearch,
    setTab,
    setChannel,
    toggleDevice,
    period,
    /** The days of a custom period, as the URL has them. */
    days: { from: fromDay, to: toDay },
    setPeriod,
    setDays,
    clear,
    /** Anything narrower than every chat. */
    isFiltered:
      tab !== "all" ||
      channel !== null ||
      deviceIds.length > 0 ||
      period !== null ||
      debouncedSearch !== "",
    selectedChatId,
    openChat,
    closeChat,
  };
}
