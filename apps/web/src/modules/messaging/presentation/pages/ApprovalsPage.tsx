import { useCallback, useMemo } from "react";
import { Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiCheckSquare } from "@/shared/components/icons";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { SectionCardSkeleton } from "@/shared/components/skeletons/SectionCardSkeleton";
import { useConfirm } from "@/shared/hooks/useConfirm";
import { useNotify } from "@/shared/hooks/useNotify";
import { useDevicesList } from "@/modules/devices";
import { ReviewMessageCard } from "@/modules/messaging/presentation/components/ReviewMessageCard";
import {
  useReviewMessage,
  useReviewMessages,
} from "@/modules/messaging/presentation/hooks/useReviewMessages";
import type {
  ReviewAction,
  ReviewMessage,
} from "@/modules/messaging/domain/entities/Message";

export function ApprovalsPage() {
  const { t } = useTranslation("approvals");
  const { t: tc } = useTranslation("common");
  const { showSuccess } = useNotify();
  const {
    data: messages = [],
    isLoading,
    isError,
    refetch,
  } = useReviewMessages();
  const { data: devices = [] } = useDevicesList();
  const review = useReviewMessage();
  const resendConfirm = useConfirm();

  const { mutate } = review;
  const run = useCallback(
    (id: string, action: ReviewAction) =>
      mutate(
        { id, action },
        { onSuccess: () => showSuccess(t(`done.${action}`)) },
      ),
    [mutate, showSuccess, t],
  );

  const { requestConfirm } = resendConfirm;
  const handleAction = useCallback(
    (message: ReviewMessage, action: ReviewAction) => {
      // It may have been delivered: sending it again can duplicate it.
      if (action === "resend" && message.status === "UNCERTAIN") {
        requestConfirm(message.id);
      } else {
        run(message.id, action);
      }
    },
    [requestConfirm, run],
  );

  const groups = useMemo(
    () =>
      [
        {
          key: "held",
          items: messages.filter((message) => message.status === "HELD"),
        },
        {
          key: "problems",
          items: messages.filter((message) => message.status !== "HELD"),
        },
      ].filter((group) => group.items.length > 0),
    [messages],
  );

  return (
    <>
      <PageHeader
        icon={FiCheckSquare}
        title={t("title")}
        description={t("description")}
      />

      {isLoading ? (
        <Stack gap={3}>
          <SectionCardSkeleton lines={2} />
          <SectionCardSkeleton lines={2} />
        </Stack>
      ) : isError && messages.length === 0 ? (
        <EmptyState
          icon={FiCheckSquare}
          title={t("error.title")}
          description={t("error.description")}
          actionLabel={tc("actions.retry")}
          onAction={() => void refetch()}
        />
      ) : messages.length === 0 ? (
        <EmptyState
          icon={FiCheckSquare}
          title={t("empty.title")}
          description={t("empty.description")}
        />
      ) : (
        <Stack gap={6}>
          {groups.map((group) => (
            <Stack key={group.key} gap={3}>
              <Text as="h2" textStyle="title" color="text.primary">
                {t(`groups.${group.key}`)}
              </Text>
              {group.items.map((message) => (
                <ReviewMessageCard
                  key={message.id}
                  message={message}
                  deviceName={
                    devices.find((device) => device.id === message.deviceId)
                      ?.name ?? "—"
                  }
                  pendingAction={
                    review.isPending && review.variables.id === message.id
                      ? review.variables.action
                      : null
                  }
                  disabled={review.isPending}
                  onAction={handleAction}
                />
              ))}
            </Stack>
          ))}
        </Stack>
      )}

      <ConfirmDialog
        isOpen={resendConfirm.isOpen}
        onClose={resendConfirm.cancel}
        onConfirm={() => resendConfirm.confirm((id) => run(id, "resend"))}
        title={t("resendConfirm.title")}
        description={t("resendConfirm.description")}
        confirmLabel={t("actions.resend")}
      />
    </>
  );
}
