import { memo, useMemo } from "react";
import { Box, chakra, Flex, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { CopyButton } from "@/shared/components/ui/CopyButton";
import type { ApiStatus } from "@/modules/account/presentation/hooks/useApiStatus";
import { sparklinePaths } from "@/modules/account/presentation/utils/sparkline";

const CHART_WIDTH = 300;
const CHART_HEIGHT = 72;

type ApiHealth = "live" | "down" | "checking";

interface ApiStatusCardProps {
  mcpUrl: string;
  /** The last answer; kept while a new check runs. */
  status: ApiStatus | undefined;
  /** The last check failed: the API did not answer this browser. */
  isDown: boolean;
}

const HEALTH_TONE: Record<ApiHealth, { color: string; bg: string }> = {
  live: { color: "status.success.onInk", bg: "border.rail" },
  down: { color: "status.error.onInk", bg: "border.rail" },
  checking: { color: "text.rail", bg: "border.rail" },
};

/**
 * The dark card on top of the API screen: whether the API answers, how long it
 * took from this browser, the MCP address to paste, and the account's requests
 * in the last 24 hours with their hourly line.
 */
export const ApiStatusCard = memo(function ApiStatusCard({
  mcpUrl,
  status,
  isDown,
}: ApiStatusCardProps) {
  const { t, i18n } = useTranslation("settings");
  const health: ApiHealth = isDown ? "down" : status ? "live" : "checking";
  const tone = HEALTH_TONE[health];
  const hourly = status?.usage.hourly;
  const paths = useMemo(
    () => sparklinePaths(hourly ?? [], CHART_WIDTH, CHART_HEIGHT),
    [hourly],
  );
  const requests = status
    ? status.usage.requests24h.toLocaleString(i18n.language)
    : "—";

  return (
    <Box
      as="section"
      aria-label={t("apiStatus.label")}
      data-cy="api-status-card"
      position="relative"
      overflow="hidden"
      borderRadius="2xl"
      bg="bg.ink"
      color="text.onInk"
      px="5"
      pt="18px"
      boxShadow="shadow.card"
      flexShrink={0}
    >
      <Flex
        align="center"
        gap="2.5"
        fontSize="xs"
        color="text.rail"
        wrap="wrap"
      >
        <Flex
          as="span"
          role="status"
          align="center"
          gap="7px"
          h="22px"
          px="9px"
          borderRadius="full"
          bg={tone.bg}
          color={tone.color}
          fontWeight="medium"
          data-health={health}
        >
          <Box
            as="span"
            aria-hidden
            position="relative"
            boxSize="6px"
            borderRadius="full"
            bg="currentColor"
            _after={
              health === "live"
                ? {
                    content: '""',
                    position: "absolute",
                    inset: 0,
                    borderRadius: "full",
                    bg: "currentColor",
                    animation:
                      "pingo-ping 2.2s cubic-bezier(0, 0, 0.2, 1) infinite",
                    _motionReduce: {
                      animation: "none",
                      transform: "scale(2.2)",
                      opacity: 0.25,
                    },
                  }
                : undefined
            }
          />
          {t(`apiStatus.${health}`)}
        </Flex>
        {status && !isDown ? (
          <>
            <Text
              as="span"
              fontVariantNumeric="tabular-nums"
              title={t("apiStatus.latencyHint")}
            >
              {t("apiStatus.latency", { ms: status.latencyMs })}
            </Text>
            <Text as="span" aria-hidden>
              ·
            </Text>
          </>
        ) : null}
        <Text as="span">{t("apiStatus.transport")}</Text>
      </Flex>

      <Flex align="center" gap="2.5" mt="3.5" minW={0}>
        <Text
          textStyle="mono"
          fontSize={{ base: "md", md: "xl" }}
          letterSpacing="-0.03em"
          truncate
          data-cy="api-status-mcp-url"
        >
          {mcpUrl}
        </Text>
        <CopyButton
          value={mcpUrl}
          ariaLabel={t("apiStatus.copyMcp")}
          color="text.rail"
          _hover={{ color: "text.onInk", bg: "border.rail" }}
          flexShrink={0}
        />
      </Flex>

      <Flex align="flex-end" gap="4" mt="2.5">
        <Flex direction="column" gap="0.5" pb="4" flexShrink={0}>
          <Text
            fontSize="2xl"
            fontWeight="semibold"
            letterSpacing="-0.03em"
            fontVariantNumeric="tabular-nums"
            data-cy="api-status-requests"
          >
            {requests}
          </Text>
          <Text fontSize="xs" color="text.rail">
            {t("apiStatus.requests")}
          </Text>
        </Flex>
        <chakra.svg
          role="img"
          aria-label={t("apiStatus.chart")}
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          preserveAspectRatio="none"
          flex="1"
          minW={0}
          h={`${CHART_HEIGHT}px`}
          display="block"
          color="status.success.onInk"
        >
          <path d={paths.area} fill="currentColor" fillOpacity={0.12} />
          <path
            d={paths.line}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </chakra.svg>
      </Flex>
    </Box>
  );
});
