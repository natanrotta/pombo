import { useCallback, useMemo, useState } from "react";
import { Box, Flex } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { FiInbox } from "@/shared/components/icons";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { FilterBar } from "@/shared/components/ui/FilterBar";
import { InlineSelect } from "@/shared/components/ui/InlineSelect";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { DeviceTypeIcon } from "@/shared/components/ui/DeviceTypeIcon";
import { ListPageSkeleton } from "@/shared/components/skeletons/ListPageSkeleton";
import { SectionCardSkeleton } from "@/shared/components/skeletons/SectionCardSkeleton";
import { useDebounce } from "@/shared/hooks/useDebounce";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import { useDevicesList } from "@/modules/devices";
import { ChatList } from "@/modules/conversations/presentation/components/ChatList";
import { ChatThread } from "@/modules/conversations/presentation/components/ChatThread";
import { useChats } from "@/modules/conversations/presentation/hooks/useConversations";
import type { Chat } from "@/modules/conversations/domain/entities/Conversation";

const ALL_DEVICES = "";

/** The conversations of every device, or of one. What is open is not in the
 *  URL: a chat id can be a phone number. */
export function InboxPage() {
  const { t } = useTranslation("conversations");
  const navigate = useNavigate();
  const { t: tc } = useTranslation("common");
  const { data: devices = [], isLoading, isError, refetch } = useDevicesList();

  const [chosenDeviceId, setChosenDeviceId] = useState(ALL_DEVICES);
  const [selected, setSelected] = useState<Chat | null>(null);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search.trim(), 300);

  const deviceNames = useMemo(
    () => new Map(devices.map(({ id, name }) => [id, name])),
    [devices],
  );
  // A deleted device cannot stay as the filter.
  const deviceId = deviceNames.has(chosenDeviceId)
    ? chosenDeviceId
    : ALL_DEVICES;
  const chatsQuery = useChats(deviceId, debouncedSearch, devices.length > 0);
  const chats = chatsQuery.data ?? [];

  // Always the device of the chat, never the one of the filter: a reply must go
  // out from the number the person wrote to. It closes if that device is gone.
  const openDevice = devices.find(({ id }) => id === selected?.deviceId);
  // The list is polled, so it has the current name of the open chat.
  const listedChat = chats.find(({ id }) => id === selected?.id);
  const openChat = openDevice ? (listedChat ?? selected) : null;
  const deviceOptions = useMemo(
    () => [
      { value: ALL_DEVICES, label: t("allDevices") },
      ...devices.map(({ id, name, type }) => ({
        value: id,
        label: name,
        icon: <DeviceTypeIcon type={type} />,
      })),
    ],
    [devices, t],
  );

  const handleDeviceChange = useCallback((id: string) => {
    setChosenDeviceId(id);
    // The open chat stays if the filter still includes it.
    setSelected((current) =>
      id === ALL_DEVICES || current?.deviceId === id ? current : null,
    );
  }, []);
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
      ) : isError && devices.length === 0 ? (
        // Not "you have no devices": only the list failed.
        <EmptyState
          icon={FiInbox}
          title={t("error.title")}
          description={t("error.description")}
          actionLabel={tc("actions.retry")}
          onAction={() => void refetch()}
        />
      ) : devices.length === 0 ? (
        <EmptyState
          icon={FiInbox}
          title={t("noDevice.title")}
          description={t("noDevice.description")}
          actionLabel={t("noDevice.action")}
          onAction={() => navigate(ROUTE_PATHS.devices)}
        />
      ) : (
        <Flex
          // Fills what the page header leaves of the panel (the shell's
          // content is a growing flex column). A zero basis keeps the chats
          // from stretching it: the list scrolls inside instead.
          flexGrow={1}
          flexBasis="0px"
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
                  <InlineSelect
                    variant="menu"
                    ariaLabel={t("filterDevice")}
                    value={deviceId}
                    onChange={handleDeviceChange}
                    options={deviceOptions}
                  />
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
                  deviceNames={deviceNames}
                  selectedId={openChat?.id ?? null}
                  onSelect={setSelected}
                />
              )}
            </Box>
          </Flex>

          <Box
            display={{ base: openChat ? "block" : "none", lg: "block" }}
            flex="1"
            minW={0}
          >
            {openChat && openDevice ? (
              <ChatThread
                key={openChat.id}
                device={openDevice}
                chat={openChat}
                chatUpdatedAt={listedChat ? chatsQuery.dataUpdatedAt : 0}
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
