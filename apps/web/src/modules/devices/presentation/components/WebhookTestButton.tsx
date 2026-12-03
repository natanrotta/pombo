import { memo } from "react";
import { Button } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useNotify } from "@/shared/hooks/useNotify";
import { useTestWebhook } from "@/modules/devices/presentation/hooks/useDevices";
import type { DeviceWebhookHook } from "@/modules/devices/domain/entities/Device";

interface WebhookTestButtonProps {
  deviceId: string;
  hook: DeviceWebhookHook;
  /** The name of the event, as the screen shows it. */
  label: string;
  /** The field holds the saved https URL: the test goes to the saved one. */
  canTest: boolean;
}

/**
 * Sends a signed sample of one event to its saved URL and says how it went:
 * the HTTP status and the time, or why it did not arrive.
 */
export const WebhookTestButton = memo(function WebhookTestButton({
  deviceId,
  hook,
  label,
  canTest,
}: WebhookTestButtonProps) {
  const { t } = useTranslation("devices");
  const { showSuccess, showError } = useNotify();
  const test = useTestWebhook(deviceId);

  const handleClick = () =>
    test.mutate(hook, {
      onSuccess: ({ delivered, statusCode, error, latencyMs }) =>
        delivered
          ? showSuccess(
              t("webhooks.test.delivered", {
                hook: label,
                status: statusCode,
                latency: latencyMs,
              }),
            )
          : showError(
              null,
              t(`webhooks.test.failed.${error ?? "http_error"}`, {
                hook: label,
                status: statusCode,
              }),
            ),
    });

  return (
    <Button
      size="xs"
      variant="outline"
      flexShrink={0}
      aria-label={t("webhooks.test.label", { hook: label })}
      title={canTest ? undefined : t("webhooks.test.unsaved")}
      disabled={!canTest}
      loading={test.isPending}
      onClick={handleClick}
    >
      {t("webhooks.test.action")}
    </Button>
  );
});
