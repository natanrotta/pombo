import { useCallback, useMemo, useState } from "react";
import { Box, Button, Flex, SimpleGrid, Stack } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  INSTAGRAM_INTERACTION_KINDS,
  type InstagramInteractionKind,
} from "@pingo/shared-types";
import { ROUTE_PATHS } from "@/app/router/RoutePaths";
import { FiMessageCircle } from "@/shared/components/icons";
import { SelectField } from "@/shared/components/forms/SelectField";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { ListPageSkeleton } from "@/shared/components/skeletons/ListPageSkeleton";
import type {
  InstagramInteraction,
  ReplyKind,
} from "@/modules/instagram/domain/entities/Instagram";
import { useInstagramAccounts } from "@/modules/instagram/presentation/hooks/useInstagramAccounts";
import { InteractionCard } from "@/modules/instagram/presentation/components/InteractionCard";
import { InteractionReplyModal } from "@/modules/instagram/presentation/components/InteractionReplyModal";
import {
  useHideInteraction,
  useInstagramInteractions,
  type KindFilter,
} from "@/modules/instagram/presentation/hooks/useInstagramInteractions";

/** The value of "every one" in a select: an empty value looks unfilled. */
const ALL = "all";

interface ReplyTarget {
  interaction: InstagramInteraction;
  kind: ReplyKind;
}

/** The comments and mentions of the Instagram accounts. They are public, so
 *  they are not in the inbox. */
export function InstagramInteractionsPage() {
  const { t } = useTranslation("instagram");
  const { t: tc } = useTranslation("common");
  const navigate = useNavigate();
  const devicesQuery = useInstagramAccounts();
  const { accounts } = devicesQuery;

  const [chosenDeviceId, setChosenDeviceId] = useState(ALL);
  const [kind, setKind] = useState<KindFilter>("");
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);

  const deviceNames = useMemo(
    () => new Map(accounts.map(({ id, name }) => [id, name])),
    [accounts],
  );
  // A deleted device cannot stay as the filter.
  const deviceId = deviceNames.has(chosenDeviceId) ? chosenDeviceId : "";
  const list = useInstagramInteractions(deviceId, kind, accounts.length > 0);
  const interactions = useMemo(
    () => list.data?.pages.flatMap((page) => page.interactions) ?? [],
    [list.data],
  );

  const hide = useHideInteraction();
  const { mutate: toggleHidden } = hide;
  const handleToggleHidden = useCallback(
    (interaction: InstagramInteraction) =>
      toggleHidden({ interaction, hidden: !interaction.isHidden }),
    [toggleHidden],
  );
  const handleReply = useCallback(
    (interaction: InstagramInteraction, replyKind: ReplyKind) =>
      setReplyTarget({ interaction, kind: replyKind }),
    [],
  );
  const handleCloseReply = useCallback(() => setReplyTarget(null), []);

  const deviceOptions = useMemo(
    () => [
      { value: ALL, label: t("filter.allDevices") },
      ...accounts.map(({ id, name }) => ({ value: id, label: name })),
    ],
    [accounts, t],
  );
  const kindOptions = useMemo(
    () => [
      { value: ALL, label: t("filter.allKinds") },
      ...INSTAGRAM_INTERACTION_KINDS.map((value) => ({
        value,
        label: t(`kind.${value}`),
      })),
    ],
    [t],
  );

  const renderList = () => {
    if (list.isLoading) return <ListPageSkeleton />;
    if (interactions.length === 0) {
      return list.isError ? (
        <EmptyState
          icon={FiMessageCircle}
          title={t("error.title")}
          description={t("error.description")}
          actionLabel={tc("actions.retry")}
          onAction={() => void list.refetch()}
        />
      ) : (
        <EmptyState
          icon={FiMessageCircle}
          title={t(deviceId || kind ? "noResults.title" : "empty.title")}
          description={t(
            deviceId || kind ? "noResults.description" : "empty.description",
          )}
          size={deviceId || kind ? "sm" : "md"}
        />
      );
    }
    return (
      <Stack gap={4}>
        <Stack
          as="ul"
          listStyleType="none"
          gap={3}
          opacity={list.isPlaceholderData ? 0.6 : 1}
          transition="opacity 150ms ease"
          data-cy="instagram-interactions"
        >
          {interactions.map((interaction) => (
            <InteractionCard
              key={interaction.id}
              interaction={interaction}
              deviceName={deviceNames.get(interaction.deviceId)}
              onReply={handleReply}
              onToggleHidden={handleToggleHidden}
              isHiding={
                hide.isPending &&
                hide.variables?.interaction.id === interaction.id
              }
            />
          ))}
        </Stack>
        {list.hasNextPage && (
          <Flex justify="center">
            <Button
              variant="outline"
              size="sm"
              loading={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              {t("loadMore")}
            </Button>
          </Flex>
        )}
      </Stack>
    );
  };

  return (
    <>
      <PageHeader
        icon={FiMessageCircle}
        title={t("title")}
        description={t("description")}
      />

      {devicesQuery.isLoading ? (
        <ListPageSkeleton />
      ) : devicesQuery.isError && accounts.length === 0 ? (
        <EmptyState
          icon={FiMessageCircle}
          title={t("error.title")}
          description={t("error.description")}
          actionLabel={tc("actions.retry")}
          onAction={() => void devicesQuery.refetch()}
        />
      ) : accounts.length === 0 ? (
        <EmptyState
          icon={FiMessageCircle}
          title={t("noAccount.title")}
          description={t("noAccount.description")}
          actionLabel={t("noAccount.action")}
          onAction={() => navigate(ROUTE_PATHS.devices)}
        />
      ) : (
        <Stack gap={5}>
          <SimpleGrid columns={{ base: 1, md: 2 }} gap={3} maxW="2xl">
            <SelectField
              label={t("filter.device")}
              options={deviceOptions}
              value={deviceId || ALL}
              onChange={(value) => setChosenDeviceId(value)}
            />
            <SelectField
              label={t("filter.kind")}
              options={kindOptions}
              value={kind || ALL}
              onChange={(value) =>
                setKind(
                  value === ALL ? "" : (value as InstagramInteractionKind),
                )
              }
            />
          </SimpleGrid>
          <Box>{renderList()}</Box>
        </Stack>
      )}

      {replyTarget && (
        <InteractionReplyModal
          key={`${replyTarget.interaction.id}:${replyTarget.kind}`}
          interaction={replyTarget.interaction}
          kind={replyTarget.kind}
          onClose={handleCloseReply}
        />
      )}
    </>
  );
}
