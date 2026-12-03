import { useCallback, useEffect, useMemo, useState } from "react";
import { Box, Flex, Heading, Icon, IconButton } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { INBOX_TABS } from "@pingo/shared-types";
import { FiCalendar, FiInbox, FiPlus } from "@/shared/components/icons";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { FilterBar } from "@/shared/components/ui/FilterBar";
import { PageTabs } from "@/shared/components/ui/PageTabs";
import { Tag } from "@/shared/components/ui/Tag";
import { ChatListSkeleton } from "@/shared/components/skeletons/ChatListSkeleton";
import {
  PAGE_GUTTER_TOP_BLEED,
  PAGE_GUTTER_X_BLEED,
} from "@/shared/constants/layout";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import { useDevicesList } from "@/modules/devices";
import { ChatConversation } from "@/modules/conversations/presentation/components/ChatConversation";
import { ChatSendsProvider } from "@/modules/conversations/presentation/context/ChatSendsProvider";
import { ChatListView } from "@/modules/conversations/presentation/components/ChatListView";
import { InboxFilterMenu } from "@/modules/conversations/presentation/components/InboxFilterMenu";
import { NewChatModal } from "@/modules/conversations/presentation/components/NewChatModal";
import { InboxPeriodFields } from "@/modules/conversations/presentation/components/InboxPeriodFields";
import { usePrefetchChatMessages } from "@/modules/conversations/presentation/hooks/useChatMessages";
import {
  useInboxChat,
  useInboxChats,
  usePrefetchTopChats,
} from "@/modules/conversations/presentation/hooks/useInbox";
import { useInboxFilters } from "@/modules/conversations/presentation/hooks/useInboxFilters";
import { formatShortDate } from "@/shared/utils/date";
import type {
  Chat,
  InboxTab,
} from "@/modules/conversations/domain/entities/Conversation";

/** The waits on screen move on with the clock. */
const CLOCK_TICK_MS = 30_000;
const TITLE_ID = "inbox-title";

/** The conversations of every device: the list (`.ilist`) beside the open
 *  conversation, side by side from `lg`, one at a time below it. */
export function InboxPage() {
  const { t } = useTranslation("conversations");
  const { t: tc } = useTranslation("common");
  const navigate = useNavigate();
  const devicesQuery = useDevicesList();
  const devices = useMemo(() => devicesQuery.data ?? [], [devicesQuery.data]);
  const deviceNames = useMemo(
    () => new Map(devices.map(({ id, name }) => [id, name])),
    [devices],
  );
  const knownDeviceIds = useMemo(
    () => (devicesQuery.data ? new Set(deviceNames.keys()) : null),
    [devicesQuery.data, deviceNames],
  );
  const filters = useInboxFilters(knownDeviceIds);
  const { filter, selectedChatId, openChat, closeChat } = filters;

  const hasDevices = devices.length > 0;
  const inbox = useInboxChats(filter, hasDevices);
  const prefetch = usePrefetchChatMessages();
  const filterKey = JSON.stringify(filter);
  usePrefetchTopChats(inbox.isPlaceholderData ? [] : inbox.chats, filterKey);

  // The list has the open chat as it is now; a link may open one it lacks.
  const listedChat = inbox.chats.find(({ id }) => id === selectedChatId);
  const isListSettled = !inbox.isLoading && !inbox.isPlaceholderData;
  const linkedChat = useInboxChat(
    selectedChatId,
    hasDevices && isListSettled && !listedChat,
  );
  const freshChat = listedChat ?? linkedChat.data ?? null;
  // While it is read by its id (it just left the list), the conversation stays
  // as it was last seen: it never closes and opens again under the cursor.
  const [lastSeen, setLastSeen] = useState<Chat | null>(null);
  if (freshChat && freshChat !== lastSeen) setLastSeen(freshChat);
  const openedChat =
    freshChat ?? (lastSeen?.id === selectedChatId ? lastSeen : null);
  // Always the device of the chat, never the one of the filter: a reply must go
  // out from the number the person wrote to. It closes if that device is gone.
  const openDevice = devices.find(({ id }) => id === openedChat?.deviceId);
  const openChatNow = openDevice ? openedChat : null;

  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setClock(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(id);
  }, []);
  const now = clock + inbox.clockOffset;

  const handleOpen = useCallback((chat: Chat) => openChat(chat.id), [openChat]);
  const [isNewChatOpen, setNewChatOpen] = useState(false);

  // The list a filter brings starts at its top, with the keyboard on nothing:
  // a new key once its own chats arrive (the old ones stay meanwhile, dimmed).
  const [listKey, setListKey] = useState(filterKey);
  if (!inbox.isPlaceholderData && !inbox.isLoading && listKey !== filterKey) {
    setListKey(filterKey);
  }

  const tabs = useMemo(
    () => INBOX_TABS.map((value) => ({ value, label: t(`tabs.${value}`) })),
    [t],
  );
  const chosenDevices = devices.filter(({ id }) =>
    filter.deviceIds.includes(id),
  );
  const { period, days } = filters;
  const periodLabel = (() => {
    if (period !== "custom") return period ? t(`period.${period}`) : null;
    // The days as the attendant reads them, at their own midnight.
    const day = (value: string) => formatShortDate(`${value}T00:00:00`);
    if (days.from && days.to) {
      return t("period.range", { from: day(days.from), to: day(days.to) });
    }
    if (days.from) return t("period.since", { from: day(days.from) });
    if (days.to) return t("period.until", { to: day(days.to) });
    return t("period.custom");
  })();

  const renderList = () => {
    if (devicesQuery.isLoading || (hasDevices && inbox.isLoading)) {
      return <ChatListSkeleton />;
    }
    if (!hasDevices) {
      return devicesQuery.isError ? (
        // Not "you have no devices": only the list failed.
        <EmptyState
          size="sm"
          icon={FiInbox}
          title={t("error.title")}
          description={t("error.description")}
          actionLabel={tc("actions.retry")}
          onAction={() => void devicesQuery.refetch()}
        />
      ) : (
        <EmptyState
          size="sm"
          icon={FiInbox}
          title={t("noDevice.title")}
          description={t("noDevice.description")}
          actionLabel={t("noDevice.action")}
          onAction={() => navigate(ROUTE_PATHS.devices)}
        />
      );
    }
    if (inbox.chats.length === 0) {
      if (inbox.isError) {
        return (
          <EmptyState
            size="sm"
            icon={FiInbox}
            title={t("error.title")}
            description={t("error.description")}
            actionLabel={tc("actions.retry")}
            onAction={() => void inbox.refetch()}
          />
        );
      }
      return filters.isFiltered ? (
        <EmptyState
          size="sm"
          icon={FiInbox}
          title={t("noMatch.title")}
          description={t("noMatch.description")}
          actionLabel={t("filters.clear")}
          onAction={filters.clear}
        />
      ) : (
        <EmptyState
          size="sm"
          icon={FiInbox}
          title={t("empty.title")}
          description={t("empty.description")}
        />
      );
    }
    return (
      <ChatListView
        key={listKey}
        chats={inbox.chats}
        deviceNames={deviceNames}
        selectedId={openChatNow?.id ?? null}
        now={now}
        // The old list on screen while a new one loads asks for no page: one
        // would be the new list's, and would restart its first load.
        hasNextPage={inbox.hasNextPage && !inbox.isPlaceholderData}
        isFetchingNextPage={inbox.isFetchingNextPage}
        hasLoadMoreFailed={inbox.hasLoadMoreFailed}
        onLoadMore={() => void inbox.fetchNextPage()}
        onOpen={handleOpen}
        onPrefetch={prefetch}
      />
    );
  };

  return (
    <ChatSendsProvider>
      <NewChatModal
        isOpen={isNewChatOpen}
        onClose={() => setNewChatOpen(false)}
        devices={devices}
        onStarted={handleOpen}
      />
      <Flex
        // The inbox bleeds to the panel's edges and fills what is left of it
        // (the shell's content is a growing flex column); a zero basis keeps the
        // chats from stretching it, so each side scrolls inside.
        flexGrow={1}
        flexBasis="0px"
        minH="420px"
        mx={PAGE_GUTTER_X_BLEED}
        mt={PAGE_GUTTER_TOP_BLEED}
        mb={-6}
        overflow="hidden"
      >
        <Flex
          as="section"
          aria-labelledby={TITLE_ID}
          direction="column"
          display={{ base: openChatNow ? "none" : "flex", lg: "flex" }}
          w={{ base: "full", lg: "340px" }}
          flexShrink={0}
          minH={0}
          // The app's gray, as the conversation beside it (`chat.bg`).
          bg="bg.canvas"
          borderRightWidth={{ lg: "1px" }}
          borderColor="border.subtle"
        >
          <Flex align="center" wrap="wrap" rowGap={3} px={4} pt="18px" pb="1.5">
            <Heading
              as="h1"
              id={TITLE_ID}
              flex="1"
              textStyle="title"
              color="text.primary"
            >
              {t("title")}
            </Heading>
            <IconButton
              variant="outline"
              size="sm"
              mr={2}
              aria-label={t("newChat.open")}
              title={t("newChat.open")}
              onClick={() => setNewChatOpen(true)}
              disabled={!hasDevices}
              data-cy="inbox-new-chat"
            >
              <Icon boxSize={4}>
                <FiPlus />
              </Icon>
            </IconButton>
            <InboxFilterMenu
              channel={filter.channel}
              onChannelChange={filters.setChannel}
              period={period}
              onPeriodChange={filters.setPeriod}
              devices={devices}
              deviceIds={filter.deviceIds}
              onToggleDevice={filters.toggleDevice}
              onClear={filters.clear}
            />
            <Box flexBasis="100%">
              <FilterBar
                size="sm"
                searchValue={filters.search}
                onSearchChange={filters.setSearch}
                searchPlaceholder={t("searchPlaceholder")}
                searchLabel={t("searchLabel")}
              />
            </Box>
          </Flex>
          <PageTabs
            items={tabs}
            value={filter.tab}
            onChange={(value) => filters.setTab(value as InboxTab)}
            ariaLabel={t("tabs.label")}
            px={4}
          />
          {period === "custom" ? (
            <InboxPeriodFields
              from={days.from}
              to={days.to}
              onChange={filters.setDays}
            />
          ) : null}
          {filter.channel || periodLabel || chosenDevices.length > 0 ? (
            <Flex gap="1.5" wrap="wrap" px={3} pt="2.5" data-cy="inbox-tags">
              {periodLabel ? (
                <Tag
                  icon={<FiCalendar />}
                  onRemove={() => filters.setPeriod(null)}
                >
                  {periodLabel}
                </Tag>
              ) : null}
              {filter.channel ? (
                <Tag
                  icon={<DeviceTypeIcon type={filter.channel} boxSize={3} />}
                  onRemove={() => filters.setChannel(null)}
                >
                  {tc(`deviceType.${filter.channel}`)}
                </Tag>
              ) : null}
              {chosenDevices.map((device) => (
                <Tag
                  key={device.id}
                  icon={<DeviceTypeIcon type={device.type} boxSize={3} />}
                  onRemove={() => filters.toggleDevice(device.id)}
                >
                  {device.name}
                </Tag>
              ))}
            </Flex>
          ) : null}
          <Flex
            direction="column"
            flex="1"
            minH={0}
            opacity={inbox.isPlaceholderData ? 0.6 : 1}
            transition="opacity 150ms ease"
          >
            {renderList()}
          </Flex>
        </Flex>

        <Box
          display={{ base: openChatNow ? "block" : "none", lg: "block" }}
          flex="1"
          minW={0}
        >
          {openChatNow && openDevice ? (
            <ChatConversation
              key={openChatNow.id}
              device={openDevice}
              chat={openChatNow}
              chatUpdatedAt={
                listedChat ? inbox.updatedAt : linkedChat.dataUpdatedAt
              }
              now={now}
              onBack={closeChat}
            />
          ) : (
            <Flex h="full" align="center" justify="center" bg="chat.bg">
              <EmptyState
                icon={FiInbox}
                title={t("nothingOpen.title")}
                description={t("nothingOpen.description")}
              />
            </Flex>
          )}
        </Box>
      </Flex>
    </ChatSendsProvider>
  );
}
