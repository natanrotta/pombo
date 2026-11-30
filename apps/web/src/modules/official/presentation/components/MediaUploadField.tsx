import { Button, Icon, Stack, Text } from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { FiPaperclip } from "@/shared/components/icons";
import type {
  OfficialMedia,
  OfficialMediaType,
} from "@/modules/official/domain/entities/OfficialMessage";
import { FilePicker } from "@/modules/official/presentation/components/FilePicker";
import { MediaUploadStatus } from "@/modules/official/presentation/components/MediaUploadStatus";
import { useMediaUpload } from "@/modules/official/presentation/hooks/useMediaUpload";
import { maxMegabytes } from "@/modules/official/presentation/utils/officialFile";

interface MediaUploadFieldProps {
  deviceId: string;
  type: OfficialMediaType;
  label: string;
  /** Gets each file that is ready, and `null` when it was taken away. Must be
   *  stable. */
  onChange: (media: OfficialMedia | null) => void;
  error?: string;
}

/** A form field for one file. Mount it with the device and the type as `key`: a
 *  file belongs to one number. */
export function MediaUploadField({
  deviceId,
  type,
  label,
  onChange,
  error,
}: MediaUploadFieldProps) {
  const { t } = useTranslation("official");
  const upload = useMediaUpload(deviceId, ALLOWED[type], onChange);

  return (
    <Stack gap={2} role="group" aria-label={label}>
      <Text textStyle="label" color="text.primary">
        {label}
      </Text>
      {!upload.file && (
        <FilePicker
          ariaLabel={label}
          allowed={ALLOWED[type]}
          onChoose={upload.choose}
        >
          {(open) => (
            <Button variant="outline" alignSelf="flex-start" onClick={open}>
              <Icon>
                <FiPaperclip />
              </Icon>
              {t("file.choose")}
            </Button>
          )}
        </FilePicker>
      )}
      <MediaUploadStatus {...upload} />
      {error && !upload.error && !upload.media ? (
        <Text role="alert" fontSize="xs" color="status.error.fg">
          {upload.file ? t("file.wait") : error}
        </Text>
      ) : (
        <Text textStyle="caption" color="text.muted">
          {t(`file.limits.${type}`, { max: maxMegabytes(type) })}
        </Text>
      )}
    </Stack>
  );
}

const ALLOWED = {
  image: ["image"],
  audio: ["audio"],
  document: ["document"],
} as const satisfies Record<OfficialMediaType, readonly OfficialMediaType[]>;
