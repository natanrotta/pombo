import { memo } from "react";
import { Box, Flex, Icon, IconButton, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import {
  FiFileText,
  FiHeadphones,
  FiImage,
  FiX,
  type IconType,
} from "@/shared/components/icons";
import { ProgressBar } from "@/shared/components/ui/ProgressBar";
import type { OfficialMediaType } from "@/modules/official/domain/entities/OfficialMessage";
import type { MediaUpload } from "@/modules/official/presentation/hooks/useMediaUpload";
import { formatFileSize } from "@/modules/official/presentation/utils/officialFile";

const ICONS: Record<OfficialMediaType, IconType> = {
  image: FiImage,
  audio: FiHeadphones,
  document: FiFileText,
};

type MediaUploadStatusProps = Pick<
  MediaUpload,
  "file" | "progress" | "error" | "clear"
>;

/** The chosen file, how much of it was uploaded, and what is wrong with it. */
export const MediaUploadStatus = memo(function MediaUploadStatus({
  file,
  progress,
  error,
  clear,
}: MediaUploadStatusProps) {
  const { t } = useTranslation("official");

  if (!file) {
    return error ? (
      <Text role="alert" fontSize="xs" color="status.error.fg">
        {error}
      </Text>
    ) : null;
  }

  const TypeIcon = ICONS[file.type];
  const isUploading = progress !== null;
  return (
    <Flex
      align="center"
      gap={3}
      px={3}
      py={2}
      bg="bg.sunken"
      borderWidth="1px"
      borderColor="border.subtle"
      borderRadius="md"
      minW={0}
    >
      <Icon boxSize={4} color="text.muted" flexShrink={0} aria-hidden="true">
        <TypeIcon />
      </Icon>
      <Box flex="1" minW={0}>
        <Text textStyle="label" color="text.primary" truncate>
          {file.name}
        </Text>
        {isUploading ? (
          <Box mt={1.5}>
            <ProgressBar value={progress} ariaLabel={t("file.uploading")} />
          </Box>
        ) : (
          <Text textStyle="caption" color="text.muted">
            {formatFileSize(file.size)}
          </Text>
        )}
      </Box>
      <IconButton
        variant="ghost"
        size="xs"
        aria-label={t(isUploading ? "file.cancel" : "file.remove")}
        onClick={clear}
      >
        <Icon>
          <FiX />
        </Icon>
      </IconButton>
    </Flex>
  );
});
