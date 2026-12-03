import { memo, useState, type ReactNode } from "react";
import { Box, Button, Flex, Icon, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiCode, FiDownload, FiEye, FiEyeOff } from "@/shared/components/icons";
import { CopyButton } from "@/shared/components/ui/CopyButton";
import { CopyField } from "@/shared/components/ui/CopyField";
import { Panel } from "@/shared/components/ui/Panel";
import { SegmentedControl } from "@/shared/components/ui/SegmentedControl";
import { ToneTile } from "@/shared/components/ui/ToneTile";

type ConnectTab = "mcp" | "rest";

/** The token's first characters, the rest hidden: enough to tell it apart. */
const maskToken = (token: string): string =>
  `${token.slice(0, 8)}${"•".repeat(12)}`;

interface ConnectPanelProps {
  restUrl: string;
  mcpUrl: string;
  /** The token created on this screen, while it is still shown; otherwise an
   *  example to replace. */
  token: string | null;
  onDownloadCollection: () => void;
}

/** A numbered step: the number on a line that joins the steps. */
function Step({
  number,
  isLast,
  text,
  children,
}: {
  number: number;
  isLast: boolean;
  text: string;
  children?: ReactNode;
}) {
  return (
    <Flex as="li" gap="3">
      <Flex direction="column" align="center" flexShrink={0}>
        <Flex
          aria-hidden
          boxSize="22px"
          borderRadius="full"
          bg="text.primary"
          color="bg.surface"
          fontSize="2xs"
          fontWeight="semibold"
          align="center"
          justify="center"
          fontVariantNumeric="tabular-nums"
        >
          {number}
        </Flex>
        {isLast ? null : <Box flex="1" w="1px" bg="border.default" mt="1" />}
      </Flex>
      <Stack gap="2" flex="1" minW={0} pt="0.5" pb={isLast ? 0 : 4.5}>
        <Text fontSize="sm" fontWeight="medium" color="text.primary">
          {text}
        </Text>
        {children}
      </Stack>
    </Flex>
  );
}

/**
 * "Conectar": how a system uses a token, by MCP or by REST, with the values of
 * this deployment ready to copy. It names only the API and the MCP, never a
 * tool that uses them.
 */
export const ConnectPanel = memo(function ConnectPanel({
  restUrl,
  mcpUrl,
  token,
  onDownloadCollection,
}: ConnectPanelProps) {
  const { t } = useTranslation("settings");
  const [tab, setTab] = useState<ConnectTab>("mcp");
  // Hidden by default; a new token starts hidden again.
  const [revealed, setRevealed] = useState<string | null>(null);
  const isRevealed = token !== null && revealed === token;
  const value = token ?? t("connect.tokenPlaceholder");
  const shown = token && !isRevealed ? maskToken(token) : value;
  const curlOf = (bearerValue: string) =>
    `curl ${restUrl}/devices -H "Authorization: Bearer ${bearerValue}"`;
  const curl = curlOf(value);

  const fields = [
    { key: "url", value: mcpUrl, shown: mcpUrl },
    { key: "header", value: "Authorization", shown: "Authorization" },
    { key: "value", value: `Bearer ${value}`, shown: `Bearer ${shown}` },
  ];

  return (
    <Panel
      as="aside"
      data-cy="connect-panel"
      w={{ base: "full", xl: "440px" }}
      flexShrink={0}
      alignSelf="flex-start"
      title={t("connect.title")}
      description={t(token ? "connect.withToken" : "connect.withoutToken")}
      icon={<ToneTile icon={FiCode} tone="warning" />}
    >
      <Box px="4" pt="3.5">
        <SegmentedControl
          ariaLabel={t("connect.label")}
          isFitted
          value={tab}
          onChange={setTab}
          options={[
            { value: "mcp", label: t("connect.mcp") },
            { value: "rest", label: t("connect.rest") },
          ]}
        />
        {token ? (
          <Button
            size="xs"
            variant="ghost"
            mt="2"
            aria-pressed={isRevealed}
            onClick={() => setRevealed(isRevealed ? null : token)}
          >
            <Icon aria-hidden>{isRevealed ? <FiEyeOff /> : <FiEye />}</Icon>
            {t(isRevealed ? "connect.hide" : "connect.reveal")}
          </Button>
        ) : null}
      </Box>
      <Box as="ol" listStyleType="none" px="4" pt="4.5" pb="5" data-tab={tab}>
        {tab === "mcp" ? (
          <>
            <Step number={1} isLast={false} text={t("connect.mcpClient")} />
            <Step number={2} isLast text={t("connect.mcpValues")}>
              {fields.map((field) => (
                <CopyField
                  key={field.key}
                  size="sm"
                  label={t(`connect.field.${field.key}`)}
                  copyLabel={t("connect.copyField", {
                    field: t(`connect.field.${field.key}`),
                  })}
                  value={field.value}
                  displayValue={field.shown}
                />
              ))}
            </Step>
          </>
        ) : (
          <>
            <Step number={1} isLast={false} text={t("connect.restHeader")}>
              <Box position="relative">
                <Box
                  as="pre"
                  data-cy="connect-curl"
                  bg="bg.ink"
                  color="text.onInk"
                  borderRadius="lg"
                  textStyle="mono"
                  fontSize="xs"
                  lineHeight="1.6"
                  p="3"
                  pr="10"
                  whiteSpace="pre-wrap"
                  wordBreak="break-all"
                >
                  {curlOf(shown)}
                </Box>
                <CopyButton
                  value={curl}
                  ariaLabel={t("connect.copyCommand")}
                  position="absolute"
                  top="1.5"
                  right="1.5"
                  size="xs"
                  color="text.rail"
                  _hover={{ color: "text.onInk", bg: "border.rail" }}
                />
              </Box>
            </Step>
            <Step number={2} isLast text={t("connect.restCollection")}>
              <Button
                size="xs"
                variant="outline"
                alignSelf="flex-start"
                onClick={onDownloadCollection}
              >
                <Icon>
                  <FiDownload />
                </Icon>
                {t("apiPage.collection.button")}
              </Button>
            </Step>
          </>
        )}
      </Box>
    </Panel>
  );
});
