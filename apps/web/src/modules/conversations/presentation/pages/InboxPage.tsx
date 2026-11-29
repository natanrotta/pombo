import { useCallback, useState } from "react";
import { Box, Flex } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { FiInbox } from "@/shared/components/icons";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { FilterBar } from "@/shared/components/ui/FilterBar";
import { InlineSelect } from "@/shared/components/ui/InlineSelect";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { ListPageSkeleton } from "@/shared/components/skeletons/ListPageSkeleton";
import { SectionCardSkeleton } from "@/shared/components/skeletons/SectionCardSkeleton";
import { useDebounce } from "@/shared/hooks/useDebounce";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import { useDevicesList } from "@/modules/devices";
import { ChatList } from "@/modules/conversations/presentation/components/ChatList";
import { ChatThread } from "@/modules/conversations/presentation/components/ChatThread";
import { useChats } from "@/modules/conversations/presentation/hooks/useConversations";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

/** The conversations of one device at a time. What is open is not in the URL:
 *  a chat id can be a phone number. */
export function InboxPage() {
  const { t } = useTranslation("conversations");
  const navigate = useNavigate();
  const { t: tc } = useTranslation("common");
  const { data: devices = [], isLoading, isError, refetch } = useDevicesList();

  const [chosenDeviceId, setChosenDeviceId] = useState("");
  const [selected, setSelected] = useState<Chat | null>(null);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search.trim(), 300);

  const device =
    devices.find(({ id }) => id === chosenDeviceId) ??
    devices.find(({ status }) => status === "CONNECTED") ??
    devices[0];
  const deviceId = device?.id ?? "";

  const chatsQuery = useChats(deviceId, debouncedSearch);
  const chats = chatsQuery.data ?? [];
  // The list is polled, so it has the current name of the open chat. The chat
  // belongs to the chosen device: it closes if that device was deleted.
  const openChat =
    selected && deviceId === chosenDeviceId
      ? (chats.find(({ jid }) => jid === selected.jid) ?? selected)
      : null;

  const handleDeviceChange = useCallback((id: string) => {
    setChosenDeviceId(id);
    setSelected(null);
  }, []);
  // Pins the device too: a status change must not swap it under an open chat.
  const handleSelect = useCallback(
    (chat: Chat) => {
      setChosenDeviceId(deviceId);
      setSelected(chat);
    },
    [deviceId],
  );
  const handleBack = useCallback(() => setSelected(null), []);

  return (
    <>
      <PageHeader
        icon={FiInbox}
        title={t("title")}
        description={t("description")}
      />

      {isLoading ? (
        <ListPageSkeleton />
      ) : isError && !device ? (
        // Not "you have no devices": only the list failed.
        <EmptyState
          icon={FiInbox}
          title={t("error.title")}
          description={t("error.description")}
          actionLabel={tc("actions.retry")}
          onAction={() => void refetch()}
        />
      ) : !device ? (
        <EmptyState
          icon={FiInbox}
          title={t("noDevice.title")}
          description={t("noDevice.description")}
          actionLabel={t("noDevice.action")}
          onAction={() => navigate(ROUTE_PATHS.devices)}
        />
      ) : (
        <Flex
          h={{ base: "calc(100dvh - 240px)", lg: "calc(100dvh - 150px)" }}
          minH="420px"
          bg="bg.surface"
          borderWidth="1px"
          borderColor="border.subtle"
          borderRadius="2xl"
          boxShadow="shadow.card"
          overflow="hidden"
        >
          <Flex
            direction="column"
            display={{ base: openChat ? "none" : "flex", lg: "flex" }}
            w={{ base: "full", lg: "340px" }}
            flexShrink={0}
            minH={0}
            borderRightWidth={{ lg: "1px" }}
            borderColor="border.subtle"
          >
            <Box p={3} borderBottomWidth="1px" borderColor="border.subtle">
              <FilterBar
                searchValue={search}
                onSearchChange={setSearch}
                searchPlaceholder={t("searchPlaceholder")}
                trailing={
                  devices.length > 1 ? (
                    <InlineSelect
                      ariaLabel={t("device")}
                      value={deviceId}
                      onChange={handleDeviceChange}
                      options={devices.map(({ id, name }) => ({
                        value: id,
                        label: name,
                      }))}
                    />
                  ) : undefined
                }
              />
            </Box>
            <Box flex="1" minH={0} overflowY="auto">
              {chatsQuery.isLoading ||
              (chats.length === 0 && chatsQuery.isPlaceholderData) ? (
                <SectionCardSkeleton lines={6} />
              ) : chats.length === 0 ? (
                <EmptyState
                  icon={FiInbox}
                  title={t(
                    chatsQuery.isError
                      ? "error.title"
                      : debouncedSearch
                        ? "noResults.title"
                        : "empty.title",
                  )}
                  description={t(
                    chatsQuery.isError
                      ? "error.description"
                      : debouncedSearch
                        ? "noResults.description"
                        : "empty.description",
                  )}
                  size="sm"
                />
              ) : (
                <ChatList
                  chats={chats}
                  selectedJid={openChat?.jid ?? null}
                  onSelect={handleSelect}
                />
              )}
            </Box>
          </Flex>

          <Box
            display={{ base: openChat ? "block" : "none", lg: "block" }}
            flex="1"
            minW={0}
          >
            {openChat ? (
              <ChatThread
                key={`${deviceId}:${openChat.jid}`}
                deviceId={deviceId}
                deviceStatus={device.status}
                chat={openChat}
                onBack={handleBack}
              />
            ) : (
              <EmptyState
                icon={FiInbox}
                title={t("nothingOpen.title")}
                description={t("nothingOpen.description")}
              />
            )}
          </Box>
        </Flex>
      )}
    </>
  );
}
