import { memo } from "react";
import { Box, Button, chakra, Flex, Icon, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import type { DeviceType } from "@pingo/shared-types";
import { FiUploadCloud, type IconType } from "@/shared/components/icons";
import { ProgressBar } from "@/shared/components/ui/ProgressBar";
import { formatFileSize } from "@/shared/utils/fileType";
import { FilePicker } from "@/modules/official";
import type { SandboxSendType } from "@/modules/messaging/domain/entities/Message";
import type { ChannelFile } from "@/modules/messaging/presentation/hooks/useChannelFile";
import {
  acceptOfSend,
  fileLimitsOf,
} from "@/modules/messaging/presentation/utils/channelFile";

interface SandboxFileFieldProps {
  type: SandboxSendType;
  channel: DeviceType;
  icon: IconType;
  file: ChannelFile;
  /** Sent without a file. */
  isMissing: boolean;
}

/** The file of a send (`.drop` → `.fchip`): what the channel takes for this
 *  type is said before choosing, and checked as soon as it is chosen. */
export const SandboxFileField = memo(function SandboxFileField({
  type,
  channel,
  icon: TypeIcon,
  file,
  isMissing,
}: SandboxFileFieldProps) {
  const { t } = useTranslation("sandbox");
  const limits = fileLimitsOf(type, channel);
  const noun = t(`file.nouns.${type}`);
  const error = file.error ?? (isMissing ? t("errors.fileRequired") : null);
  const isUploading = file.progress !== null;

  return (
    <Box role="group" aria-label={t("file.label")}>
      <Text textStyle="label" color="text.secondary" mb="1.5">
        {t("file.label")}
      </Text>
      {file.file ? (
        <Flex
          align="center"
          gap="3"
          py="2"
          pe="2"
          ps="2.5"
          borderRadius="10px"
          borderWidth="1px"
          borderColor="border.default"
          bg="bg.surface"
          minW={0}
        >
          <Flex
            align="center"
            justify="center"
            boxSize="30px"
            borderRadius="9px"
            bg="bg.muted"
            color="text.secondary"
            flexShrink={0}
            aria-hidden
          >
            <Icon boxSize="4">
              <TypeIcon />
            </Icon>
          </Flex>
          <Box flex="1" minW={0}>
            <Text fontSize="sm" fontWeight="500" color="text.primary" truncate>
              {file.file.name}
            </Text>
            {isUploading ? (
              <Box mt="1.5">
                <ProgressBar
                  value={file.progress ?? 0}
                  ariaLabel={t("file.uploading", {
                    percent: Math.round((file.progress ?? 0) * 100),
                  })}
                />
              </Box>
            ) : (
              <Text textStyle="caption" color="text.muted">
                {formatFileSize(file.file.size)}
              </Text>
            )}
          </Box>
          <Button variant="ghost" size="xs" onClick={file.clear}>
            {t("file.remove")}
          </Button>
        </Flex>
      ) : (
        <FilePicker
          ariaLabel={t("file.choose", { noun })}
          allowed={[]}
          accept={acceptOfSend(type, channel)}
          onChoose={file.choose}
        >
          {(open) => (
            <chakra.button
              type="button"
              onClick={open}
              aria-invalid={error ? true : undefined}
              display="flex"
              alignItems="center"
              gap="3"
              w="full"
              p="3"
              borderRadius="10px"
              borderWidth="1px"
              borderStyle="dashed"
              borderColor={error ? "status.error.fg" : "border.default"}
              bg="bg.muted"
              textAlign="start"
              cursor="pointer"
              transition="border-color 150ms ease, background-color 150ms ease"
              _hover={{ borderColor: "border.strong", bg: "bg.hover" }}
              _focusVisible={{
                outline: "2px solid",
                outlineColor: "border.brand",
                outlineOffset: "1px",
              }}
            >
              <Flex
                align="center"
                justify="center"
                boxSize="30px"
                borderRadius="9px"
                bg="bg.surface"
                color="text.secondary"
                flexShrink={0}
                aria-hidden
              >
                <Icon boxSize="4">
                  <FiUploadCloud />
                </Icon>
              </Flex>
              <Flex direction="column" lineHeight="1.4" minW={0}>
                <Text fontSize="sm" fontWeight="500" color="text.primary">
                  {t("file.choose", { noun })}
                </Text>
                {limits && (
                  <Text fontSize="xs" color="text.muted">
                    {t("file.limits", limits)}
                  </Text>
                )}
              </Flex>
            </chakra.button>
          )}
        </FilePicker>
      )}
      {error && (
        <Text role="alert" fontSize="xs" color="status.error.fg" mt="1.5">
          {error}
        </Text>
      )}
    </Box>
  );
});
